import { STORAGE_KEY, DEFAULT_PREFS } from '../data/defaults.js';
import { ALL_CARD_TYPES, TYPE_PACKS, TEXTBOOK_CORE_TYPE_IDS } from '../data/conjugationTypes.js';
import { RULES, wordKey, wordKind, getWordMeta, enabledTypeIdsFor } from './conjugator.js';
import { filterWordsForStudyScope } from './vocabularyProgression.js';
import { diagnoseMistake } from './mistakeDiagnosis.js';
import { retryWithBackoff } from './retry.js';
import { mergeStagedLocalSnapshots } from './localJournal.js';
import { abortableQuery, withCloudDeadline } from './cloudDeadline.js';
import {
  admitLearnerSnapshot,
  assertExpectedCloudOwner,
  cloudCasArguments,
  createStorageEpochTracker,
  parseSnapshotJson,
  readCloudCommitResult,
  requireCloudRevision,
} from './persistenceContracts.js';
import {
  defaultReadinessState,
  mergeReadinessState,
  normalizeReadinessState,
} from './readiness.js';
import { getMinimalPairSet, mergeMinimalPairProgress } from './minimalPairs.js';
import { mergePracticePrefs } from './practicePrefs.js';
import { normalizeWordListKeys } from './lexiconArtifacts.js';
import { buildRuleCandidates } from './ruleCandidates.js';
import { defaultReviewScope, normalizeReviewScope, reviewTypeIdsForState } from './reviewScope.js';
import {
  QUICK_PRACTICE_DEFAULT_TYPE_IDS,
  defaultWeaknessState,
  deriveWeaknessSubcategory,
  mergeWeaknessState,
  normalizeWeaknessState,
  rankedWeaknessLanes,
  recencyDecayFactor,
  weaknessLaneForCard,
  weaknessLaneScore,
  weaknessScoreForCard,
} from './subcategoryWeakness.js';
import {
  defaultPracticeSelection,
  effectiveTypeIdsForPracticeSelection,
  mergePracticeSelections,
  normalizePracticeSelection,
} from './practiceSelection.js';
import {
  defaultPracticeStats,
  mergePracticeStats,
  normalizePracticeStats,
} from './practiceStats.js';
import { buildCategoryStrengthRows, buildFormStrengthRows } from './formStrength.js';
import { practiceCategoryForType } from '../data/practiceTaxonomy.js';
import { reconcileDerivedProgressState } from './derivedProgress.js';
import {
  isRecord,
  learnerDataError,
  validateLearnerBundle,
  validateLearnerState,
} from './learnerStateValidation.js';
import {
  adoptSyncMetadata,
  assertPendingSyncResetOwner,
  bindPendingSyncReset,
  clearPendingSyncReset,
  getLocalSyncDeviceId,
  mergeSyncSidecar,
  pendingSyncResetIntent,
  rebaseSyncReset,
  stripPendingSyncReset,
} from './syncMetadata.js';

export const DAY = 86400000;
export const SRS_SCHEMA_VERSION = 4;
export const DICTIONARY_TYPE_ID = 'dictionary';
const REVIEW_ROTATION_SIZE = 8;
const SEVERE_FORM_GAP = 15;
const MAX_FORM_RUN = 3;
const BEGINNER_LADDER_CARD_COUNT = 5;
const BEGINNER_LADDER_STAGES = [
  { group: 'ichidan', type: 'plain-past' },
  { group: 'ichidan', type: 'plain-negative' },
  { group: 'godan', type: 'plain-negative' },
  { group: 'godan', type: 'polite-present' },
  { group: 'godan', type: 'plain-past' },
];
const SIMPLE_GODAN_ENDINGS = /[うくぐすつぬぶむ]$/;

const RETIRED_REPAIR_DRILL_LIST_ID = 'repair-drill';
const storageEpoch = createStorageEpochTracker();

export function getRecoveryBackup() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  const key = JSON.parse(raw).recoveryBackupKey;
  return typeof key === 'string' && key.startsWith('jp-backup-recovery:')
    ? localStorage.getItem(key)
    : null;
}

export function acceptCurrentStorageSnapshot() {
  storageEpoch.accept(localStorage, localStorage.getItem(STORAGE_KEY));
}

export function assertCurrentStorageEpoch() {
  if (typeof localStorage === 'undefined') return;
  storageEpoch.assertCurrent(localStorage, STORAGE_KEY);
}

export function wordSrsKey(word) {
  if (!word) return '';
  return `${wordKind(word)}:${word.group}:${word.dict}:${word.reading}`;
}

export function cardIdFor(word, targetTypeId) {
  const key = wordSrsKey(word);
  return key && targetTypeId ? `${key}|${targetTypeId}` : '';
}

// Reading sources share saved dictionary totals, but not retries or rotation.
export function practiceCardKey(card) {
  if (!card?.id) return '';
  return card.type === DICTIONARY_TYPE_ID && card.sourceType
    ? `${card.id}|${card.sourceType}`
    : card.id;
}

const PRACTICE_RETRY_LIMIT = 20;

function newerRetryOutcome(candidate, previous) {
  if (!previous) return true;
  return (
    (candidate.at - previous.at ||
      compareSyncText(candidate.eventId, previous.eventId) ||
      Number(previous.missed) - Number(candidate.missed)) > 0
  );
}

function retryQueueFromOutcomes(outcomes) {
  return Object.entries(outcomes)
    .filter(([, outcome]) => outcome.missed)
    .sort(
      ([leftKey, left], [rightKey, right]) =>
        right.at - left.at ||
        compareSyncText(right.eventId, left.eventId) ||
        compareSyncText(leftKey, rightKey),
    )
    .slice(0, PRACTICE_RETRY_LIMIT)
    .map(([key]) => key);
}

function mergePracticeRetries(...states) {
  const outcomes = new Map();
  function retain(key, outcome) {
    if (newerRetryOutcome(outcome, outcomes.get(key))) outcomes.set(key, outcome);
  }
  for (const state of states) {
    const explicit = state.retryOutcomes || {};
    for (const [key, outcome] of Object.entries(explicit)) retain(key, outcome);

    // Older snapshots carry queue membership and bounded mistake history.
    // Import only known misses and corrections, without recreating dropped misses.
    const queued = new Set(state.retryQueue || []);
    const described = new Set();
    for (const mistake of state.mistakes || []) {
      if (mistake.dimension || (mistake.type === DICTIONARY_TYPE_ID && !mistake.promptType))
        continue;
      const key = practiceCardKey({
        id: cardIdFor(mistake, mistake.type),
        type: mistake.type,
        sourceType: mistake.promptType,
      });
      if (!key || Object.hasOwn(explicit, key) || (!mistake.resolved && !queued.has(key))) continue;
      described.add(key);
      retain(key, {
        at: Number(mistake.resolved ? mistake.resolvedAt || mistake.at : mistake.at) || 0,
        eventId: mistake.resolved ? '' : String(mistake.lastAttemptId || ''),
        missed: !mistake.resolved,
      });
    }
    for (const key of queued) {
      if (!Object.hasOwn(explicit, key) && !described.has(key))
        retain(key, { at: 0, eventId: '', missed: true });
    }
  }
  const retryOutcomes = Object.fromEntries(outcomes);
  return { retryOutcomes, retryQueue: retryQueueFromOutcomes(retryOutcomes) };
}

export function recordPracticeRetry(state, key, { at, eventId, correct }) {
  return mergePracticeRetries(state, {
    retryOutcomes: { [key]: { at, eventId, missed: !correct } },
  });
}

export function typeIdFromCardId(cardId) {
  const id = String(cardId || '');
  const marker = id.lastIndexOf('|');
  return marker >= 0 ? id.slice(marker + 1) : id;
}

export function wordKeyFromCardId(cardId) {
  const id = String(cardId || '');
  const readingMarker = id.lastIndexOf(`|${DICTIONARY_TYPE_ID}|`);
  const marker = readingMarker >= 0 ? readingMarker : id.lastIndexOf('|');
  return marker >= 0 ? id.slice(0, marker) : '';
}

export function freshCardLimit() {
  return 60;
}

export function bonusFreshCardLimit() {
  return 30;
}

function newCardsIntroducedToday(state = {}) {
  const today = localDateKey();
  return Object.values(state.cards || {}).filter((card) => card?.introducedDate === today).length;
}

function wordPriority(word, wordLists = []) {
  const meta = getWordMeta(word);
  const listBoost = (wordLists || []).some((list) => (list.wordKeys || []).includes(wordKey(word)))
    ? -10000
    : 0;
  const genki = Number(meta.lesson || meta.lessons?.[0] || 999);
  const minna = Number(meta.minnaLesson || meta.minnaLessons?.[0] || 999);
  const jlptRank = { N5: 0, N4: 1, N3: 2, N2: 3, N1: 4 }[meta.jlpt] ?? 9;
  return listBoost + Math.min(genki, minna) * 100 + jlptRank * 10 + wordKey(word).length;
}

export function normalizeWordLists(wordLists = []) {
  return Array.isArray(wordLists)
    ? wordLists
        .filter((list) => list && list.id !== RETIRED_REPAIR_DRILL_LIST_ID)
        .map((list) => ({ ...list, wordKeys: normalizeWordListKeys(list.wordKeys) }))
    : [];
}

export function loadAll() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    storageEpoch.accept(localStorage, raw);
    if (!raw) return mergeStagedLocalSnapshots(null);
    const parsed = admitLearnerSnapshot(parseSnapshotJson(raw), (source) => {
      if (!isRecord(source)) throw learnerDataError('Saved learner data is not an object.');
      if (!isRecord(source.state) || !isRecord(source.state.cards))
        throw learnerDataError('Saved learner card data is missing.');
      validateLearnerBundle(source);
    });
    for (const key of ['customVerbs', 'customAdjectives', 'wordLists']) {
      if (Object.hasOwn(parsed, key) && !Array.isArray(parsed[key]))
        throw learnerDataError(`Saved ${key} is not an array.`);
    }
    return mergeStagedLocalSnapshots(
      adoptSyncMetadata(
        {
          ...parsed,
          wordLists: normalizeWordLists(parsed.wordLists),
          ...(parsed.practicePrefs
            ? { practicePrefs: mergePracticePrefs(parsed.practicePrefs) }
            : {}),
        },
        getLocalSyncDeviceId(),
      ),
    );
  } catch (error) {
    throw error?.code === 'LEARNER_DATA_INVALID'
      ? error
      : learnerDataError(`Saved learner data could not be read: ${error.message}`);
  }
}

// Detect the browser's various flavors of "localStorage is full".
export function isQuotaExceeded(e) {
  return !!(
    e &&
    (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22)
  );
}

// Both the pending journal and main snapshot must be able to reclaim disposable
// AI cache space. Never evict learner snapshots or recovery copies to save one.
export function writeWithQuotaRecovery(write) {
  try {
    return write();
  } catch (error) {
    if (!isQuotaExceeded(error)) throw error;
    pruneAICache();
    clearAICache();
    try {
      return write();
    } catch (retryError) {
      if (isQuotaExceeded(retryError)) {
        throw Object.assign(
          new Error('Storage full — export your data in Settings to free up space.'),
          { isQuotaError: true },
        );
      }
      throw retryError;
    }
  }
}

export function saveAll(
  state,
  customVerbs,
  customAdjectives,
  wordLists,
  syncConfig,
  lastSyncedAt,
  practicePrefs = DEFAULT_PREFS,
  syncMeta = null,
  options = {},
) {
  assertCurrentStorageEpoch();
  // The recovery pointer belongs to this browser, never to synced learner data.
  const previousRaw = localStorage.getItem(STORAGE_KEY);
  let previousRecoveryKey;
  try {
    previousRecoveryKey = JSON.parse(previousRaw || '{}').recoveryBackupKey;
  } catch {
    /* A confirmed restore may replace unreadable data. */
  }
  const recoveryBackupKey = options.recoveryBackupKey ?? previousRecoveryKey;
  const payload = JSON.stringify({
    state,
    customVerbs,
    customAdjectives,
    wordLists: normalizeWordLists(wordLists),
    syncConfig,
    lastSyncedAt,
    practicePrefs: mergePracticePrefs(practicePrefs),
    syncMeta,
    ...(recoveryBackupKey ? { recoveryBackupKey } : {}),
  });
  writeWithQuotaRecovery(() => localStorage.setItem(STORAGE_KEY, payload));
  storageEpoch.accept(localStorage, payload);
  return payload;
}

// ============================================================================
// AI CACHE WITH TTL
// ============================================================================
const AI_CACHE_TTL = 7 * DAY;
const AI_CACHE_KEYS = ['katachiya_ai_explanations_cache', 'katachiya_ai_sentence_cache'];

export function readAICacheEntry(storageKey, cacheKey, maxAge = AI_CACHE_TTL) {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const store = JSON.parse(raw);
    const entry = store[cacheKey];
    if (!Number.isFinite(entry?.ts)) return null;
    const age = Date.now() - entry.ts;
    if (age < 0 || age >= maxAge) return null;
    return entry;
  } catch {
    return null;
  }
}

export function setAICache(storageKey, cacheKey, value, ts = Date.now()) {
  try {
    const raw = localStorage.getItem(storageKey);
    const store = raw ? JSON.parse(raw) : {};
    store[cacheKey] = { ts, v: value };
    localStorage.setItem(storageKey, JSON.stringify(store));
  } catch {}
}

export function pruneAICache() {
  const now = Date.now();
  for (const key of AI_CACHE_KEYS) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const store = JSON.parse(raw);
      let changed = false;
      for (const k of Object.keys(store)) {
        const entry = store[k];
        if (entry && typeof entry === 'object' && entry.ts && now - entry.ts > AI_CACHE_TTL) {
          delete store[k];
          changed = true;
        }
      }
      if (changed) localStorage.setItem(key, JSON.stringify(store));
    } catch {}
  }
}

// Drop the entire AI cache (used as a last-resort eviction when storage is
// full). The cache is purely a network/cost optimization, so clearing it only
// costs a re-fetch — never user progress.
export function clearAICache() {
  for (const key of AI_CACHE_KEYS) {
    try {
      localStorage.removeItem(key);
    } catch {}
  }
}

// Rough estimate of how many bytes this app is using in localStorage (UTF-16,
// so ~2 bytes/char). Used by Settings to warn before the user hits the wall.
export function estimateStorageBytes() {
  if (typeof localStorage === 'undefined') return 0;
  let total = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      const isAppKey =
        key === STORAGE_KEY || key.startsWith('katachiya') || key.startsWith('jp-verb');
      if (!isAppKey) continue;
      const value = localStorage.getItem(key) || '';
      total += (key.length + value.length) * 2;
    }
  } catch {
    return total;
  }
  return total;
}

export function getSystemTheme() {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function resolveThemePreference(theme = 'system', systemTheme = getSystemTheme()) {
  return theme === 'dark' || theme === 'light' ? theme : systemTheme;
}

// ============================================================================
// CLOUD SYNC
// ============================================================================
import * as supabaseClientModule from './supabase.js';

function configuredSupabaseClient() {
  return supabaseClientModule.getLoadedSupabaseClient?.() || null;
}

async function requireSupabaseClient() {
  const loaded = configuredSupabaseClient();
  if (loaded) return loaded;
  if (supabaseClientModule.loadSupabaseClient) return supabaseClientModule.loadSupabaseClient();
  throw new Error('Supabase client is not configured');
}

export function syncReady() {
  return supabaseClientModule.isSupabaseConfigured?.() ?? false;
}

/**
 * @param {any} session
 * @param {string} expectedUserId
 */
function assertExpectedCloudUser(session, expectedUserId) {
  assertExpectedCloudOwner(session?.user?.id || '', expectedUserId);
}

/** @param {string} [expectedUserId] */
export async function cloudFetch(expectedUserId = '') {
  return withCloudDeadline(async (signal) => {
    const supabase = await requireSupabaseClient();

    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      assertExpectedCloudUser(session, expectedUserId);
      return null;
    }
    assertExpectedCloudUser(session, expectedUserId);

    // Retry transient network/5xx failures so a flaky connection doesn't abort
    // the read; auth/RLS errors fail fast (non-transient) (improvement #14).
    return retryWithBackoff(async () => {
      const query = supabase
        .from('srs_sync')
        .select('data, updated_at, revision')
        .eq('id', session.user.id)
        .maybeSingle();
      const { data, error } = await abortableQuery(query, signal);
      if (error) throw error;
      return data?.data ? { ...data, data: stripPendingSyncReset(data.data) } : data;
    });
  });
}

/**
 * @param {unknown} payload
 * @param {string} [expectedUserId]
 * @param {import('./persistenceContracts.js').CloudRevision | undefined} [expectedRevision]
 */
export async function cloudUpsert(payload, expectedUserId = '', expectedRevision = undefined) {
  return withCloudDeadline(async (signal) => {
    const supabase = await requireSupabaseClient();
    const revision = requireCloudRevision(expectedRevision);

    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) throw new Error('User is not authenticated');
    assertExpectedCloudUser(session, expectedUserId);
    if (!expectedUserId) throw new Error('Expected cloud user is required');

    return retryWithBackoff(async () => {
      const query = supabase.rpc(
        'cas_srs_sync',
        cloudCasArguments(payload, expectedUserId, revision),
      );
      const { data, error } = await abortableQuery(query, signal);
      if (error) {
        if (
          error.code === '40001' ||
          String(error.message || '').includes('sync_revision_conflict')
        ) {
          const conflict = Object.assign(
            new Error('Cloud changed while saving; retrying is required'),
            { code: 'SYNC_REVISION_CONFLICT' },
          );
          throw conflict;
        }
        throw error;
      }
      return readCloudCommitResult(data);
    });
  });
}

export async function syncCloudPayload(localPayload, expectedUserId = '', options = {}) {
  const attempts = Math.max(1, Number(options.attempts) || 4);
  let lastConflict = null;
  const ownerSafePayload = bindPendingSyncReset(localPayload, expectedUserId);
  const pendingReset = assertPendingSyncResetOwner(ownerSafePayload, expectedUserId);
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const cloud = await cloudFetch(expectedUserId);
    const mergedPayload = cloud?.data
      ? mergeSyncPayload(ownerSafePayload, cloud.data, { userId: expectedUserId })
      : ownerSafePayload;
    const nextPayload = pendingReset
      ? clearPendingSyncReset(mergedPayload, pendingReset.eventId)
      : mergedPayload;
    try {
      const row = await cloudUpsert(nextPayload, expectedUserId, cloud?.revision ?? null);
      return { payload: nextPayload, row };
    } catch (error) {
      if (error?.code !== 'SYNC_REVISION_CONFLICT') throw error;
      lastConflict = error;
    }
  }
  throw lastConflict || new Error('Cloud changed repeatedly; sync needs retry');
}

// Parse the cloud row's updated_at into epoch millis (0 when absent/invalid).
export function cloudTimestamp(cloud) {
  if (!cloud || !cloud.updated_at) return 0;
  const t = new Date(cloud.updated_at).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function hasKeys(value) {
  return !!value && typeof value === 'object' && Object.keys(value).length > 0;
}

function hasItems(value) {
  return Array.isArray(value) && value.length > 0;
}

function sameJSON(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function hasCustomPracticePrefs(prefs) {
  if (!prefs || typeof prefs !== 'object') return false;
  const normalized = mergePracticePrefs(prefs);
  return Object.keys(normalized).some((key) => !sameJSON(normalized[key], DEFAULT_PREFS[key]));
}

function hasProgressBucketData(bucket) {
  if (!bucket || typeof bucket !== 'object') return false;
  return Object.values(bucket).some((value) => {
    if (typeof value === 'number') return value > 0;
    if (Array.isArray(value)) return value.length > 0;
    if (value && typeof value === 'object') return hasKeys(value);
    return false;
  });
}

function hasLocalStateData(state) {
  if (!state || typeof state !== 'object') return false;
  const base = defaultState();
  return !!(
    hasKeys(state.cards) ||
    hasKeys(state.verbStats) ||
    hasKeys(state.retryOutcomes) ||
    hasItems(state.retryQueue) ||
    hasItems(state.mistakes) ||
    hasProgressBucketData(state.shadow) ||
    hasProgressBucketData(state.ambient) ||
    hasProgressBucketData(state.game) ||
    hasProgressBucketData(state.onbin) ||
    hasProgressBucketData(state.register) ||
    hasProgressBucketData(state.meaning) ||
    hasProgressBucketData(state.mock) ||
    hasProgressBucketData(state.reader) ||
    hasProgressBucketData(state.production) ||
    hasProgressBucketData(state.transformation) ||
    hasProgressBucketData(state.weakness) ||
    hasKeys(state.minimalPairs?.bySet) ||
    hasItems(state.reference?.recentSearches) ||
    hasItems(state.reference?.history) ||
    !!state.reference?.selected ||
    hasItems(state.reference?.weakRules) ||
    hasItems(state.reviewScope?.excludedWordKeys) ||
    hasItems(state.reviewScope?.excludedFormFamilyIds) ||
    hasItems(state.reviewScope?.recommendations) ||
    (state.practiceStats?.lifetime?.attempted || 0) > 0 ||
    hasProgressBucketData(state.classify) ||
    !sameJSON(state.practiceSelection, base.practiceSelection) ||
    (Array.isArray(state.enabledTypes) && !sameJSON(state.enabledTypes, base.enabledTypes))
  );
}

function normalizeSyncPayload(value) {
  if (!value || typeof value !== 'object') return {};
  if (
    'state' in value ||
    'customVerbs' in value ||
    'customAdjectives' in value ||
    'wordLists' in value ||
    'practicePrefs' in value
  ) {
    return value;
  }
  return { state: value };
}

function hasLocalSyncData(value) {
  const payload = normalizeSyncPayload(value);
  return !!(
    pendingSyncResetIntent(payload) ||
    hasLocalStateData(payload.state) ||
    hasItems(payload.customVerbs) ||
    hasItems(payload.customAdjectives) ||
    hasItems(payload.wordLists) ||
    hasCustomPracticePrefs(payload.practicePrefs)
  );
}

// Decide what to do after a cloud fetch, given the timestamp of our last
// successful sync. This is the conflict-resolution core, kept pure so it can
// be tested without rendering the app:
//   - 'merge' cloud changed since our last sync AND we have local data → merge
//   - 'pull'  cloud changed but local has no SRS data yet → adopt cloud data
//   - 'push'  local is newer, or the cloud row is empty/new → upload local
//   - 'noop'  timestamps match → already in sync
export function resolveSyncAction(cloud, localSyncedAt = 0, localState = null) {
  if (!cloud || !cloud.data) return 'push';
  const cloudAt = cloudTimestamp(cloud);
  if (cloudAt > localSyncedAt) {
    return hasLocalSyncData(localState) ? 'merge' : 'pull';
  }
  if (cloudAt < localSyncedAt) return 'push';
  if (localState == null) return 'noop';
  return sameJSON(normalizeSyncPayload(localState), normalizeSyncPayload(cloud.data))
    ? 'noop'
    : 'merge';
}

/**
 * @param {{
 *   state?: any,
 *   customVerbs?: any[],
 *   customAdjectives?: any[],
 *   wordLists?: any[],
 *   practicePrefs?: any,
 *   syncMeta?: any,
 * }} [parts]
 */
export function buildSyncPayload({
  state,
  customVerbs,
  customAdjectives,
  wordLists,
  practicePrefs,
  syncMeta,
} = {}) {
  return {
    state: state || defaultState(),
    customVerbs: Array.isArray(customVerbs) ? customVerbs : [],
    customAdjectives: Array.isArray(customAdjectives) ? customAdjectives : [],
    wordLists: normalizeWordLists(wordLists),
    practicePrefs: mergePracticePrefs(practicePrefs),
    syncMeta: syncMeta || null,
  };
}

function syncWordKey(word) {
  return word && word.group && word.dict ? wordKey(word) : JSON.stringify(word);
}

function mergeWordArrays(local = [], cloud = []) {
  const byKey = new Map();
  for (const word of cloud || []) byKey.set(syncWordKey(word), word);
  for (const word of local || []) byKey.set(syncWordKey(word), word);
  return [...byKey.values()];
}

function mergeListKeys(field, localList, cloudList) {
  const keys = [...(cloudList?.[field] || []), ...(localList?.[field] || [])];
  return keys.length ? [...new Set(keys)] : undefined;
}

function mergeWordLists(local = [], cloud = []) {
  const byId = new Map();
  for (const list of normalizeWordLists(cloud)) {
    if (list?.id) byId.set(list.id, { ...list });
  }
  for (const list of normalizeWordLists(local)) {
    if (!list?.id) continue;
    const existing = byId.get(list.id);
    if (!existing) {
      byId.set(list.id, { ...list });
      continue;
    }
    const merged = { ...existing, ...list };
    const wordKeys = mergeListKeys('wordKeys', list, existing);
    const words = mergeListKeys('words', list, existing);
    if (wordKeys) merged.wordKeys = wordKeys;
    if (words) merged.words = words;
    byId.set(list.id, merged);
  }
  return normalizeWordLists([...byId.values()]);
}

function mergeSyncPracticePrefs(localPrefs, cloudPrefs) {
  const local = localPrefs ? mergePracticePrefs(localPrefs) : null;
  const cloud = cloudPrefs ? mergePracticePrefs(cloudPrefs) : null;
  const merged = { ...(cloud || {}) };
  let changed = false;
  if (local) {
    for (const key of Object.keys(local)) {
      if (!sameJSON(local[key], DEFAULT_PREFS[key])) {
        merged[key] = local[key];
        changed = true;
      }
    }
  }
  if (changed || hasKeys(merged)) return mergePracticePrefs(merged);
  return local || DEFAULT_PREFS;
}

export function mergeSyncPayload(localPayload, cloudPayload, options = {}) {
  const builtLocal = buildSyncPayload(localPayload);
  const builtCloud = buildSyncPayload(cloudPayload);
  const storedPendingReset = pendingSyncResetIntent(builtLocal);
  const activePendingReset = pendingSyncResetIntent(builtLocal, options.userId);
  const ownerSafeLocal =
    storedPendingReset && options.userId && !activePendingReset
      ? clearPendingSyncReset(builtLocal, storedPendingReset.eventId)
      : builtLocal;
  const preparedLocal =
    activePendingReset && !options.skipPendingResetRebase
      ? rebaseSyncReset(ownerSafeLocal, builtCloud, activePendingReset.domains)
      : ownerSafeLocal;
  const local = adoptSyncMetadata(
    preparedLocal,
    localPayload?.syncMeta?.deviceId || getLocalSyncDeviceId(),
  );
  const cloud = adoptSyncMetadata(builtCloud);
  const mergedBase = {
    state: hasLocalStateData(local.state)
      ? mergeCloudState(local.state, cloud.state)
      : cloud.state || local.state,
    customVerbs: mergeWordArrays(local.customVerbs, cloud.customVerbs),
    customAdjectives: mergeWordArrays(local.customAdjectives, cloud.customAdjectives),
    wordLists: mergeWordLists(local.wordLists, cloud.wordLists),
    practicePrefs: mergeSyncPracticePrefs(local.practicePrefs, cloud.practicePrefs),
  };
  const merged = mergeSyncSidecar(local, cloud, mergedBase, local.syncMeta.deviceId);
  const result = {
    ...merged,
    state: reconcileDerivedProgressState(merged.state).state,
    wordLists: normalizeWordLists(merged.wordLists),
    practicePrefs: mergePracticePrefs(merged.practicePrefs),
  };
  validateLearnerBundle(result);
  return result;
}

// Scheduling follows the latest graded answer, including a newer miss. Evidence
// counts are materialized separately from idempotent writer contributions.
function mergeCardSourceTypeStats(local = {}, cloud = {}) {
  const merged = {};
  for (const typeId of new Set([...Object.keys(local || {}), ...Object.keys(cloud || {})])) {
    const left = local?.[typeId] || {};
    const right = cloud?.[typeId] || {};
    const correct = maxNum(left.correct, right.correct);
    const incorrect = maxNum(left.incorrect, right.incorrect);
    const lastAt = maxNum(left.lastAt, right.lastAt);
    const latest =
      maxNum(right.lastAt, right.lastSeen) > maxNum(left.lastAt, left.lastSeen) ||
      (maxNum(right.lastAt, right.lastSeen) === maxNum(left.lastAt, left.lastSeen) &&
        String(right.lastAttemptId || '') > String(left.lastAttemptId || ''))
        ? right
        : left;
    if (Object.keys(left).length || Object.keys(right).length) {
      merged[typeId] = {
        ...left,
        ...right,
        ...deterministicSyncValue(left, right),
        correct,
        incorrect,
        ...(Object.hasOwn(left, 'lastAt') || Object.hasOwn(right, 'lastAt')
          ? { lastAt: lastAt || null }
          : {}),
        ...(Object.hasOwn(left, 'lastSeen') || Object.hasOwn(right, 'lastSeen')
          ? { lastSeen: maxNum(left.lastSeen, right.lastSeen) }
          : {}),
        ...(latest.lastAttemptId ? { lastAttemptId: latest.lastAttemptId } : {}),
      };
    }
  }
  return merged;
}

export function mergeCards(local = {}, cloud = {}) {
  const merged = {};
  for (const key of new Set([...Object.keys(local), ...Object.keys(cloud)])) {
    const lc = local[key];
    const cc = cloud[key];
    const sourceTypeStats = mergeCardSourceTypeStats(lc?.sourceTypeStats, cc?.sourceTypeStats);
    const hasSourceTypeStats = Object.keys(sourceTypeStats).length > 0;
    const candidates = [lc, cc].filter(Boolean);
    const preferred = candidates.sort(
      (a, b) =>
        maxNum(b.lastSeen, 0) - maxNum(a.lastSeen, 0) ||
        compareSyncText(String(b.lastAttemptId || ''), String(a.lastAttemptId || '')) ||
        compareSyncText(stableSyncStringify(a), stableSyncStringify(b)),
    )[0];
    merged[key] = hasSourceTypeStats ? { ...preferred, sourceTypeStats } : preferred;
  }
  return merged;
}

// Merge two verbStats maps: per-word per-rule, take the entry with more `seen`.
export function mergeVerbStats(local = {}, cloud = {}) {
  const merged = {};
  for (const word of new Set([...Object.keys(local), ...Object.keys(cloud)])) {
    const lw = local[word] || {};
    const cw = cloud[word] || {};
    merged[word] = {};
    for (const ruleId of new Set([...Object.keys(lw), ...Object.keys(cw)])) {
      const left = lw[ruleId];
      const right = cw[ruleId];
      if (!left || !right) {
        merged[word][ruleId] = left || right;
        continue;
      }
      const leftSeen = Number(left.seen) || 0;
      const rightSeen = Number(right.seen) || 0;
      merged[word][ruleId] =
        leftSeen === rightSeen
          ? deterministicSyncValue(left, right)
          : leftSeen > rightSeen
            ? left
            : right;
    }
  }
  return merged;
}

// Merge two mistakes arrays: union by key, keeping the most-recent entry.
export function mergeMistakes(local = [], cloud = []) {
  const byKey = new Map();
  for (const m of [...cloud, ...local]) {
    const prev = byKey.get(m.key);
    const changedAt = maxNum(m.at, m.resolvedAt);
    const previousChangedAt = maxNum(prev?.at, prev?.resolvedAt);
    if (
      !prev ||
      changedAt > previousChangedAt ||
      (changedAt === previousChangedAt && stableSyncStringify(m) > stableSyncStringify(prev))
    ) {
      byKey.set(m.key, m);
    }
  }
  return [...byKey.values()]
    .sort((a, b) => b.at - a.at || compareSyncText(stableSyncStringify(a), stableSyncStringify(b)))
    .slice(0, 50);
}

// Take the higher of two numeric values, treating nullish as 0.
function maxNum(a, b) {
  return Math.max(Number(a) || 0, Number(b) || 0);
}

function stableSyncStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableSyncStringify).join(',')}]`;
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableSyncStringify(value[key])}`)
    .join(',')}}`;
}

function compareSyncText(left, right) {
  return left === right ? 0 : left > right ? 1 : -1;
}

function deterministicSyncValue(left, right) {
  if (left === undefined || left === null) return right;
  if (right === undefined || right === null) return left;
  return stableSyncStringify(left) >= stableSyncStringify(right) ? left : right;
}

function mergeProgressValue(left, right) {
  if (typeof left === 'number' || typeof right === 'number') return maxNum(left, right);
  if (typeof left === 'boolean' || typeof right === 'boolean') return !!(left || right);
  if (Array.isArray(left) || Array.isArray(right)) {
    const byValue = new Map();
    for (const value of [...(left || []), ...(right || [])]) {
      byValue.set(stableSyncStringify(value), value);
    }
    return [...byValue.entries()]
      .sort(([a], [b]) => compareSyncText(a, b))
      .map(([, value]) => value);
  }
  if (left && typeof left === 'object' && right && typeof right === 'object') {
    const merged = {};
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
      merged[key] = mergeProgressValue(left[key], right[key]);
    }
    return merged;
  }
  return deterministicSyncValue(left, right);
}

function preferredProgressSnapshot(left = {}, right = {}, primary = 'lastAt') {
  const leftPrimary = Number(left?.[primary]) || 0;
  const rightPrimary = Number(right?.[primary]) || 0;
  if (leftPrimary !== rightPrimary) return leftPrimary > rightPrimary ? left : right;
  return deterministicSyncValue(left || {}, right || {});
}

function mergeLatestProgressSnapshot(
  left = {},
  right = {},
  numericFields = [],
  primary = 'lastAt',
) {
  const preferred = preferredProgressSnapshot(left, right, primary);
  const merged = { ...preferred };
  for (const field of numericFields) merged[field] = maxNum(left?.[field], right?.[field]);
  return merged;
}

function mergeRecentProgressRows(left = [], right = [], limit = 20) {
  const byKey = new Map();
  for (const row of [...(left || []), ...(right || [])]) {
    const key = row?.id || stableSyncStringify(row);
    const previous = byKey.get(key);
    byKey.set(key, previous ? preferredProgressSnapshot(previous, row, 'at') : row);
  }
  return [...byKey.values()]
    .sort(
      (a, b) =>
        (Number(b?.at) || 0) - (Number(a?.at) || 0) ||
        compareSyncText(stableSyncStringify(a), stableSyncStringify(b)),
    )
    .slice(0, limit);
}

function mergeReferenceProgress(local, cloud) {
  const left = local || {};
  const right = cloud || {};
  const recentSearches = [
    ...new Set([...(left.recentSearches || []), ...(right.recentSearches || [])]),
  ]
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .sort()
    .slice(0, 12);
  const historyByKey = new Map();
  for (const row of [...(left.history || []), ...(right.history || [])]) {
    if (!row?.dict || !row?.reading || !row?.group) continue;
    const key = `${row.group}:${row.dict}:${row.reading}`;
    const previous = historyByKey.get(key);
    historyByKey.set(
      key,
      previous
        ? mergeLatestProgressSnapshot(previous, row, ['count', 'lastAt'])
        : { ...row, count: Number(row.count) || 1, lastAt: Number(row.lastAt) || 1 },
    );
  }
  const weakRuleByKey = new Map();
  for (const rule of [...(left.weakRules || []), ...(right.weakRules || [])]) {
    if (!rule?.key) continue;
    const previous = weakRuleByKey.get(rule.key);
    weakRuleByKey.set(
      rule.key,
      previous
        ? mergeLatestProgressSnapshot(previous, rule, ['addedAt'], 'addedAt')
        : { ...rule, addedAt: Number(rule.addedAt) || 1 },
    );
  }
  const selected = preferredProgressSnapshot(left.selected, right.selected, 'selectedAt');
  return {
    recentSearches,
    history: [...historyByKey.values()]
      .sort(
        (a, b) =>
          (Number(b.lastAt) || 0) - (Number(a.lastAt) || 0) ||
          compareSyncText(stableSyncStringify(a), stableSyncStringify(b)),
      )
      .slice(0, 24),
    selected:
      selected?.dict && selected?.reading && selected?.group
        ? { ...selected, selectedAt: Number(selected.selectedAt) || 1 }
        : null,
    weakRules: [...weakRuleByKey.values()]
      .sort(
        (a, b) =>
          (Number(b.addedAt) || 0) - (Number(a.addedAt) || 0) ||
          compareSyncText(String(a.key), String(b.key)),
      )
      .slice(0, 24),
  };
}

function mergeSessionProgress(local = {}, cloud = {}) {
  const mistakePatterns = {};
  for (const key of new Set([
    ...Object.keys(local.mistakePatterns || {}),
    ...Object.keys(cloud.mistakePatterns || {}),
  ])) {
    mistakePatterns[key] = mergeLatestProgressSnapshot(
      local.mistakePatterns?.[key],
      cloud.mistakePatterns?.[key],
      ['count', 'latestAt'],
      'latestAt',
    );
  }
  return {
    reviewed: maxNum(local.reviewed, cloud.reviewed),
    correct: maxNum(local.correct, cloud.correct),
    skipped: maxNum(local.skipped, cloud.skipped),
    currentStreak: maxNum(local.currentStreak, cloud.currentStreak),
    bestStreak: maxNum(local.bestStreak, cloud.bestStreak),
    recentOutcomes: mergeRecentProgressRows(local.recentOutcomes, cloud.recentOutcomes, 6),
    mistakePatterns,
  };
}

function mergeReviewScopeProgress(local = {}, cloud = {}) {
  const recommendationById = new Map();
  for (const item of [...(local.recommendations || []), ...(cloud.recommendations || [])]) {
    const key = item?.id || stableSyncStringify(item);
    const previous = recommendationById.get(key);
    recommendationById.set(key, previous ? deterministicSyncValue(previous, item) : item);
  }
  return normalizeReviewScope({
    excludedWordKeys: [
      ...new Set([...(local.excludedWordKeys || []), ...(cloud.excludedWordKeys || [])]),
    ].sort(),
    excludedFormFamilyIds: [
      ...new Set([...(local.excludedFormFamilyIds || []), ...(cloud.excludedFormFamilyIds || [])]),
    ].sort(),
    recommendations: [...recommendationById.values()].sort((a, b) =>
      compareSyncText(stableSyncStringify(a), stableSyncStringify(b)),
    ),
  });
}

export function emptyTransformationStats() {
  return {
    attempted: 0,
    correct: 0,
    lastAt: null,
    bySource: {},
    byTarget: {},
    byPair: {},
    byDirection: {},
  };
}

function mergeProgressBucket(local = {}, cloud = {}) {
  local = local || {};
  cloud = cloud || {};
  const latest =
    maxNum(cloud.lastAt, 0) > maxNum(local.lastAt, 0) ||
    (maxNum(cloud.lastAt, 0) === maxNum(local.lastAt, 0) &&
      String(cloud.lastAttemptId || '') > String(local.lastAttemptId || ''))
      ? cloud
      : local;
  return {
    attempted: maxNum(local.attempted, cloud.attempted),
    correct: maxNum(local.correct, cloud.correct),
    lastAt: maxNum(local.lastAt, cloud.lastAt) || null,
    ...(latest.lastAttemptId ? { lastAttemptId: latest.lastAttemptId } : {}),
  };
}

function mergeProgressMap(local = {}, cloud = {}) {
  const merged = {};
  for (const key of new Set([...Object.keys(local || {}), ...Object.keys(cloud || {})])) {
    merged[key] = mergeProgressBucket(local?.[key], cloud?.[key]);
  }
  return merged;
}

function mergeGameProgressBucket(local = {}, cloud = {}) {
  const newer = preferredProgressSnapshot(local, cloud);
  return {
    ...newer,
    dict: newer?.dict || deterministicSyncValue(local?.dict, cloud?.dict),
    reading: newer?.reading || deterministicSyncValue(local?.reading, cloud?.reading),
    meaning: newer?.meaning || deterministicSyncValue(local?.meaning, cloud?.meaning),
    group: newer?.group || deterministicSyncValue(local?.group, cloud?.group),
    attempted: maxNum(local?.attempted, cloud?.attempted),
    correct: maxNum(local?.correct, cloud?.correct),
    incorrect: maxNum(local?.incorrect, cloud?.incorrect),
    lastAt: maxNum(local?.lastAt, cloud?.lastAt) || null,
  };
}

function mergeGameProgressMap(local = {}, cloud = {}) {
  const merged = {};
  for (const key of new Set([...Object.keys(local || {}), ...Object.keys(cloud || {})])) {
    merged[key] = mergeGameProgressBucket(local?.[key], cloud?.[key]);
  }
  return merged;
}

export function mergeTransformationStats(local = {}, cloud = {}) {
  const bySource = mergeProgressMap(local?.bySource, cloud?.bySource);
  const byTarget = mergeProgressMap(local?.byTarget, cloud?.byTarget);
  const byPair = mergeProgressMap(local?.byPair, cloud?.byPair);
  const byDirection = mergeProgressMap(local?.byDirection, cloud?.byDirection);
  const pairTotals = Object.values(byPair).reduce(
    (sum, bucket) => ({
      attempted: sum.attempted + (bucket.attempted || 0),
      correct: sum.correct + (bucket.correct || 0),
    }),
    { attempted: 0, correct: 0 },
  );
  const top = mergeProgressBucket(local, cloud);
  return {
    ...emptyTransformationStats(),
    ...top,
    attempted: pairTotals.attempted || top.attempted,
    correct: pairTotals.attempted ? pairTotals.correct : top.correct,
    bySource,
    byTarget,
    byPair,
    byDirection,
  };
}

export function gradeTransformationStats(stats = null, attempt = {}) {
  const base = { ...emptyTransformationStats(), ...(stats || {}) };
  const ok = !!attempt.correct;
  const sourceType = attempt.sourceType || 'dictionary';
  const targetType = attempt.targetType || 'dictionary';
  const direction = attempt.direction || 'forward';
  const now = Number(attempt.now) || Date.now();
  const bump = (bucket = {}) => ({
    attempted: (bucket.attempted || 0) + 1,
    correct: (bucket.correct || 0) + (ok ? 1 : 0),
    lastAt: now,
  });
  const pairKey = `${sourceType}->${targetType}`;
  return {
    ...base,
    attempted: (base.attempted || 0) + 1,
    correct: (base.correct || 0) + (ok ? 1 : 0),
    lastAt: now,
    ...(attempt.eventId ? { lastAttemptId: String(attempt.eventId) } : {}),
    bySource: { ...(base.bySource || {}), [sourceType]: bump(base.bySource?.[sourceType]) },
    byTarget: { ...(base.byTarget || {}), [targetType]: bump(base.byTarget?.[targetType]) },
    byPair: { ...(base.byPair || {}), [pairKey]: bump(base.byPair?.[pairKey]) },
    byDirection: { ...(base.byDirection || {}), [direction]: bump(base.byDirection?.[direction]) },
  };
}

// Merge two full SRS state blobs from different devices. Card-level merging
// ensures that progress graded on device A and device B are both preserved
// rather than one silently winning the conflict.
export function mergeCloudState(local, cloud) {
  if (!local) return cloud;
  if (!cloud) return local;
  if (sameJSON(local, cloud)) return local;
  const normalizedLocal =
    local.schemaVersion === SRS_SCHEMA_VERSION
      ? local
      : {
          ...local,
          schemaVersion: SRS_SCHEMA_VERSION,
          cards: {},
          verbStats: {},
          retryQueue: [],
          retryOutcomes: {},
          readiness: defaultReadinessState(),
          weakness: defaultWeaknessState(),
          transformation: emptyTransformationStats(),
          enabledTypes: [...QUICK_PRACTICE_DEFAULT_TYPE_IDS],
        };
  const normalizedCloud =
    cloud.schemaVersion === SRS_SCHEMA_VERSION
      ? cloud
      : {
          ...cloud,
          schemaVersion: SRS_SCHEMA_VERSION,
          cards: {},
          verbStats: {},
          retryQueue: [],
          retryOutcomes: {},
          readiness: defaultReadinessState(),
          weakness: defaultWeaknessState(),
          transformation: emptyTransformationStats(),
          enabledTypes: [...QUICK_PRACTICE_DEFAULT_TYPE_IDS],
        };
  local = normalizedLocal;
  cloud = normalizedCloud;
  const practiceSelection = mergePracticeSelections(
    local.practiceSelection,
    cloud.practiceSelection,
  );
  const mistakes = mergeMistakes(local.mistakes || [], cloud.mistakes || []);
  const merged = {
    ...local,
    schemaVersion: SRS_SCHEMA_VERSION,
    cards: mergeCards(local.cards || {}, cloud.cards || {}),
    verbStats: mergeVerbStats(local.verbStats || {}, cloud.verbStats || {}),
    ...mergePracticeRetries(local, cloud),
    mistakes,
    readiness: mergeReadinessState(local.readiness, cloud.readiness),
    weakness: mergeWeaknessState(local.weakness, cloud.weakness),
    practiceSelection,
    practiceStats: mergePracticeStats(local.practiceStats, cloud.practiceStats),
    enabledTypes: effectiveTypeIdsForPracticeSelection(practiceSelection),
    classify: {
      attempted: maxNum(local.classify?.attempted, cloud.classify?.attempted),
      correct: maxNum(local.classify?.correct, cloud.classify?.correct),
      byGroup: mergeProgressValue(local.classify?.byGroup || {}, cloud.classify?.byGroup || {}),
    },
    shadow: {
      attempted: maxNum(local.shadow?.attempted, cloud.shadow?.attempted),
      totalRating: maxNum(local.shadow?.totalRating, cloud.shadow?.totalRating),
      byScenario: mergeProgressValue(
        local.shadow?.byScenario || {},
        cloud.shadow?.byScenario || {},
      ),
    },
    ambient: {
      sessions: maxNum(local.ambient?.sessions, cloud.ambient?.sessions),
      played: maxNum(local.ambient?.played, cloud.ambient?.played),
      lastAt: maxNum(local.ambient?.lastAt, cloud.ambient?.lastAt) || null,
    },
    game: {
      played: maxNum(local.game?.played, cloud.game?.played),
      bestScore: maxNum(local.game?.bestScore, cloud.game?.bestScore),
      bestCombo: maxNum(local.game?.bestCombo, cloud.game?.bestCombo),
      byType: mergeGameProgressMap(local.game?.byType, cloud.game?.byType),
      byWord: mergeGameProgressMap(local.game?.byWord, cloud.game?.byWord),
    },
    onbin: {
      attempted: maxNum(local.onbin?.attempted, cloud.onbin?.attempted),
      correct: maxNum(local.onbin?.correct, cloud.onbin?.correct),
      hints: maxNum(local.onbin?.hints, cloud.onbin?.hints),
      streak: maxNum(local.onbin?.streak, cloud.onbin?.streak),
      bestStreak: maxNum(local.onbin?.bestStreak, cloud.onbin?.bestStreak),
      byPattern: mergeProgressValue(local.onbin?.byPattern || {}, cloud.onbin?.byPattern || {}),
    },
    register: {
      attempted: maxNum(local.register?.attempted, cloud.register?.attempted),
      correct: maxNum(local.register?.correct, cloud.register?.correct),
      streak: maxNum(local.register?.streak, cloud.register?.streak),
      bestStreak: maxNum(local.register?.bestStreak, cloud.register?.bestStreak),
      byPattern: mergeProgressValue(
        local.register?.byPattern || {},
        cloud.register?.byPattern || {},
      ),
      byVerb: mergeProgressValue(local.register?.byVerb || {}, cloud.register?.byVerb || {}),
    },
    meaning: {
      attempted: maxNum(local.meaning?.attempted, cloud.meaning?.attempted),
      correct: maxNum(local.meaning?.correct, cloud.meaning?.correct),
      byWord: mergeProgressValue(local.meaning?.byWord || {}, cloud.meaning?.byWord || {}),
    },
    mock: {
      taken: maxNum(local.mock?.taken, cloud.mock?.taken),
      bestPct: maxNum(local.mock?.bestPct, cloud.mock?.bestPct),
      lastPct: preferredProgressSnapshot(local.mock, cloud.mock)?.lastPct || 0,
      lastScore: preferredProgressSnapshot(local.mock, cloud.mock)?.lastScore || 0,
      lastTotal: preferredProgressSnapshot(local.mock, cloud.mock)?.lastTotal || 0,
      lastAt: maxNum(local.mock?.lastAt, cloud.mock?.lastAt) || null,
      bySkill: mergeProgressValue(local.mock?.bySkill || {}, cloud.mock?.bySkill || {}),
    },
    reader: {
      sessions: maxNum(local.reader?.sessions, cloud.reader?.sessions),
      chars: maxNum(local.reader?.chars, cloud.reader?.chars),
      encounters: maxNum(local.reader?.encounters, cloud.reader?.encounters),
      wordSeen: mergeProgressValue(local.reader?.wordSeen || {}, cloud.reader?.wordSeen || {}),
      lastAt: maxNum(local.reader?.lastAt, cloud.reader?.lastAt) || null,
    },
    production: {
      attempted: maxNum(local.production?.attempted, cloud.production?.attempted),
      correct: maxNum(local.production?.correct, cloud.production?.correct),
      lastScore: preferredProgressSnapshot(local.production, cloud.production)?.lastScore || 0,
      lastAt: maxNum(local.production?.lastAt, cloud.production?.lastAt) || null,
    },
    guide: {
      attempted: maxNum(local.guide?.attempted, cloud.guide?.attempted),
      correct: maxNum(local.guide?.correct, cloud.guide?.correct),
      assisted: maxNum(local.guide?.assisted, cloud.guide?.assisted),
      byStep: Object.fromEntries(
        ['base', 'group', 'answer'].map((id) => [
          id,
          {
            attempted: maxNum(
              local.guide?.byStep?.[id]?.attempted,
              cloud.guide?.byStep?.[id]?.attempted,
            ),
            correct: maxNum(local.guide?.byStep?.[id]?.correct, cloud.guide?.byStep?.[id]?.correct),
            assisted: maxNum(
              local.guide?.byStep?.[id]?.assisted,
              cloud.guide?.byStep?.[id]?.assisted,
            ),
          },
        ]),
      ),
      recent: mergeRecentProgressRows(local.guide?.recent, cloud.guide?.recent, 20),
    },
    transformation: mergeTransformationStats(local.transformation, cloud.transformation),
    minimalPairs: mergeMinimalPairProgress(local.minimalPairs, cloud.minimalPairs),
    reference: mergeReferenceProgress(local.reference, cloud.reference),
    session: mergeSessionProgress(local.session, cloud.session),
    reviewScope: mergeReviewScopeProgress(local.reviewScope, cloud.reviewScope),
  };
  return merged;
}

// ============================================================================
// SRS STATE LOGIC
// ============================================================================
export function localDateKey(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * DAY);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function normalizeReferenceState(ref = null) {
  if (!ref) ref = {};
  const selected =
    ref.selected && ref.selected.dict && ref.selected.reading && ref.selected.group
      ? {
          dict: ref.selected.dict,
          reading: ref.selected.reading,
          meaning: ref.selected.meaning || '',
          group: ref.selected.group,
          selectedAt: ref.selected.selectedAt || Date.now(),
        }
      : null;
  const recentSearches = Array.isArray(ref.recentSearches)
    ? ref.recentSearches
        .map((s) => String(s || '').trim())
        .filter(Boolean)
        .slice(0, 12)
    : [];
  const history = Array.isArray(ref.history)
    ? ref.history
        .filter((w) => w && w.dict && w.reading && w.group)
        .map((w) => ({
          dict: w.dict,
          reading: w.reading,
          meaning: w.meaning || '',
          group: w.group,
          lastAt: w.lastAt || Date.now(),
          count: w.count || 1,
        }))
        .slice(0, 24)
    : [];
  const weakRules = Array.isArray(ref.weakRules)
    ? ref.weakRules
        .filter((rule) => rule && rule.key && rule.group && rule.typeId)
        .map((rule) => ({
          key: String(rule.key),
          group: String(rule.group),
          typeId: String(rule.typeId),
          kind: rule.kind === 'adjective' ? 'adjective' : 'verb',
          label: String(rule.label || rule.typeId),
          hint: String(rule.hint || ''),
          addedAt: Number(rule.addedAt) || Date.now(),
        }))
        .filter((rule, index, all) => all.findIndex((other) => other.key === rule.key) === index)
        .slice(0, 24)
    : [];
  return { recentSearches, history, selected, weakRules };
}

/** @returns {Record<string, any>} */
export function defaultState() {
  const practiceSelection = defaultPracticeSelection();
  const enabledTypes = effectiveTypeIdsForPracticeSelection(practiceSelection);
  return {
    schemaVersion: SRS_SCHEMA_VERSION,
    cards: {},
    verbStats: {},
    retryQueue: [],
    retryOutcomes: {},
    mistakes: [],
    shadow: { attempted: 0, totalRating: 0, byScenario: {} },
    ambient: { sessions: 0, played: 0, lastAt: null },
    game: { played: 0, bestScore: 0, bestCombo: 0, byType: {}, byWord: {} },
    onbin: { attempted: 0, correct: 0, hints: 0, streak: 0, bestStreak: 0, byPattern: {} },
    register: { attempted: 0, correct: 0, streak: 0, bestStreak: 0, byPattern: {}, byVerb: {} },
    readiness: defaultReadinessState(),
    meaning: { attempted: 0, correct: 0, byWord: {} },
    mock: {
      taken: 0,
      bestPct: 0,
      lastPct: 0,
      lastScore: 0,
      lastTotal: 0,
      lastAt: null,
      bySkill: {},
    },
    reader: { sessions: 0, chars: 0, encounters: 0, wordSeen: {}, lastAt: null },
    production: { attempted: 0, correct: 0, lastScore: 0, lastAt: null },
    guide: {
      attempted: 0,
      correct: 0,
      assisted: 0,
      byStep: {
        base: { attempted: 0, correct: 0, assisted: 0 },
        group: { attempted: 0, correct: 0, assisted: 0 },
        answer: { attempted: 0, correct: 0, assisted: 0 },
      },
      recent: [],
    },
    transformation: emptyTransformationStats(),
    minimalPairs: { bySet: {} },
    reference: normalizeReferenceState(),
    reviewScope: defaultReviewScope(),
    practiceSelection,
    practiceStats: defaultPracticeStats(),
    enabledTypes,
    weakness: defaultWeaknessState(),
    session: {
      reviewed: 0,
      correct: 0,
      skipped: 0,
      currentStreak: 0,
      bestStreak: 0,
      recentOutcomes: [],
      mistakePatterns: {},
    },
    classify: { attempted: 0, correct: 0, byGroup: {} },
  };
}

export function mergeState(saved, sessionOverride) {
  const base = defaultState();
  if (!saved) {
    return { ...base, session: { ...base.session, ...(sessionOverride || {}) } };
  }
  validateLearnerState(saved);
  const merged = {
    ...base,
    ...(saved || {}),
    schemaVersion: SRS_SCHEMA_VERSION,
    cards: saved.cards || {},
    verbStats: saved.verbStats || {},
    ...mergePracticeRetries(saved),
    mistakes: Array.isArray(saved && saved.mistakes) ? saved.mistakes : [],
    shadow: (saved && saved.shadow) || base.shadow,
    ambient: (saved && saved.ambient) || base.ambient,
    game: {
      ...base.game,
      ...((saved && saved.game) || {}),
      byType: (saved && saved.game && saved.game.byType) || {},
      byWord: (saved && saved.game && saved.game.byWord) || {},
    },
    onbin: (saved && saved.onbin) || base.onbin,
    register: (saved && saved.register) || base.register,
    readiness: normalizeReadinessState(saved.readiness || base.readiness),
    weakness: normalizeWeaknessState(saved.weakness || base.weakness),
    meaning: (saved && saved.meaning) || base.meaning,
    mock: (saved && saved.mock) || base.mock,
    reader: {
      ...base.reader,
      ...((saved && saved.reader) || {}),
      wordSeen: (saved && saved.reader && saved.reader.wordSeen) || {},
    },
    production: (saved && saved.production) || base.production,
    guide: {
      ...base.guide,
      ...((saved && saved.guide) || {}),
      byStep: {
        ...base.guide.byStep,
        ...((saved && saved.guide && saved.guide.byStep) || {}),
      },
      recent: Array.isArray(saved && saved.guide && saved.guide.recent)
        ? saved.guide.recent.slice(0, 20)
        : [],
    },
    transformation: mergeTransformationStats(base.transformation, saved.transformation),
    minimalPairs: mergeMinimalPairProgress(base.minimalPairs, saved && saved.minimalPairs),
    reference: normalizeReferenceState(saved && saved.reference ? saved.reference : null),
    reviewScope: normalizeReviewScope(saved && saved.reviewScope ? saved.reviewScope : null),
    practiceSelection: normalizePracticeSelection(saved && saved.practiceSelection),
    practiceStats: normalizePracticeStats(saved && saved.practiceStats),
    classify: (saved && saved.classify) || base.classify,
    // An accepted current-schema snapshot may predate optional session fields.
    // Add empty defaults without replacing saved totals or inventing outcomes.
    session: { ...base.session, ...(sessionOverride || saved.session || {}) },
  };
  merged.enabledTypes = effectiveTypeIdsForPracticeSelection(merged.practiceSelection);

  return reconcileDerivedProgressState(merged).state;
}

export function recordMistake(
  mistakes,
  item,
  type,
  promptType,
  userAnswer,
  expected,
  options = {},
) {
  const dimension = options.dimension || null;
  const sourceType = options.sourceType || promptType || null;
  const targetType = options.targetType || type;
  const key = dimension
    ? `${item.group}|${item.dict}|${type}|${promptType || 'dictionary'}|${dimension}|${sourceType || 'dictionary'}|${targetType}`
    : `${item.group}|${item.dict}|${type}|${promptType || 'dictionary'}`;
  const now = Number(options.now) || Date.now();
  const prior = (mistakes || []).find((m) => m.key === key);
  const mistakeDiagnosis = diagnoseMistake({ item, type, promptType, userAnswer, expected });
  const fresh = {
    key,
    dict: item.dict,
    reading: item.reading,
    meaning: item.meaning,
    group: item.group,
    type,
    promptType: promptType || null,
    userAnswer,
    expected,
    diagnosis: mistakeDiagnosis,
    at: now,
    ...(options.eventId ? { lastAttemptId: String(options.eventId) } : {}),
    count: (prior?.count || 0) + 1,
    resolved: false,
    minimalPairSetId: options.minimalPairSetId || null,
    ...(dimension
      ? {
          dimension,
          sourceType: sourceType || 'dictionary',
          targetType,
          direction: options.direction || null,
        }
      : {}),
  };
  return [fresh, ...(mistakes || []).filter((m) => m.key !== key)].slice(0, 50);
}

export function markMistakeResolved(mistakes, key, options = {}) {
  return (mistakes || []).map((m) =>
    m.key === key ? { ...m, resolved: true, resolvedAt: Number(options.now) || Date.now() } : m,
  );
}

// recentMiss is a half-life-decayed miss accumulator (14-day half-life via
// recencyDecayFactor). It cools both with elapsed time and with correct
// answers (×0.6 each), so "missed often long ago, reliable now" converges to
// ~0 within a good session. The cap bounds pickWeakWeighted's quadratic
// weights so one disaster card cannot monopolize weighted sampling.
const RECENT_MISS_CAP = 6;
const RECENT_MISS_RECOVERY = 0.6;

export function gradeCard(card, correct, now = Date.now()) {
  const isNew = !card;
  if (!card)
    card = {
      ease: 2.5,
      interval: 0,
      reps: 0,
      nextReview: 0,
      correct: 0,
      incorrect: 0,
      lastSeen: 0,
    };
  const decayedMiss = (Number(card.recentMiss) || 0) * recencyDecayFactor(card.lastSeen, now);
  const sourceTypeStats = card.sourceTypeStats ? { sourceTypeStats: card.sourceTypeStats } : {};
  if (correct) {
    let iv;
    if (card.reps === 0) iv = 1;
    else if (card.reps === 1) iv = 3;
    else iv = Math.ceil(card.interval * card.ease);
    // SM-2: ease grows slightly with each correct answer so mastered cards
    // drift toward longer intervals over time.
    const ease = Math.min(2.5, card.ease + 0.1);
    return {
      ...(isNew ? { introducedDate: localDateKey(), createdAt: now } : {}),
      ...(card.introducedDate ? { introducedDate: card.introducedDate } : {}),
      ...(card.createdAt ? { createdAt: card.createdAt } : {}),
      ...sourceTypeStats,
      ease,
      reps: card.reps + 1,
      interval: iv,
      nextReview: now + iv * DAY,
      correct: card.correct + 1,
      incorrect: card.incorrect,
      recentMiss: Math.min(RECENT_MISS_CAP, decayedMiss * RECENT_MISS_RECOVERY),
      lastSeen: now,
    };
  }
  return {
    ...(isNew ? { introducedDate: localDateKey(), createdAt: now } : {}),
    ...(card.introducedDate ? { introducedDate: card.introducedDate } : {}),
    ...(card.createdAt ? { createdAt: card.createdAt } : {}),
    ...sourceTypeStats,
    ease: Math.max(1.3, card.ease - 0.2),
    reps: 0,
    interval: 0,
    nextReview: now + 60000,
    correct: card.correct,
    incorrect: card.incorrect + 1,
    recentMiss: Math.min(RECENT_MISS_CAP, decayedMiss + 1),
    lastSeen: now,
  };
}

// Recency-weighted miss terms shared by cardWeakScore and ruleWeakScore.
// reps resets to 0 on every miss, so it doubles as a consecutive-correct
// streak that damps lifetime miss rate. Cards saved before recentMiss existed
// fall back to a bounded, decayed slice of their lifetime incorrect count so
// old saves stop scoring mastered cards as weak forever.
function cardMissTerms(card = {}, now = Date.now()) {
  const reviews = (card.correct || 0) + (card.incorrect || 0);
  const missRate = reviews ? (card.incorrect || 0) / reviews : 0;
  const streakDamp = 1 / (1 + 0.35 * (Number(card.reps) || 0));
  const recentMiss = Number.isFinite(Number(card.recentMiss))
    ? Number(card.recentMiss) * recencyDecayFactor(card.lastSeen, now)
    : Math.min(3, card.incorrect || 0) * recencyDecayFactor(card.lastSeen, now) * streakDamp;
  return recentMiss * 3 + missRate * 4 * streakDamp;
}

function decayedMistakeCount(mistakes, now, filter) {
  return (mistakes || [])
    .filter((m) => !m.resolved && filter(m))
    .reduce((sum, m) => sum + (m.count || 1) * Math.max(0.25, recencyDecayFactor(m.at, now)), 0);
}

export function cardWeakScore(state, cardId, word = null, typeId = null, options = {}) {
  const now = options.now || Date.now();
  const resolvedType = typeId || typeIdFromCardId(cardId);
  const card = (state.cards || {})[cardId] || {};
  const lane = word && resolvedType ? weaknessLaneForCard(word, resolvedType) : null;
  const laneScore = lane
    ? options.laneScores
      ? options.laneScores.get(lane.key) || 0
      : weaknessScoreForCard(state.weakness, word, resolvedType, { now })
    : 0;
  const unresolved = decayedMistakeCount(
    state.mistakes,
    now,
    (m) =>
      (!resolvedType || m.type === resolvedType) &&
      (!word || (m.dict === word.dict && m.group === word.group)),
  );
  return cardMissTerms(card, now) + unresolved * 3 + laneScore * 1.4;
}

function practiceWeaknessScorer(state, now) {
  const cardScores = new Map(
    Object.entries(state.cards).map(([id, card]) => [id, cardMissTerms(card || {}, now)]),
  );
  const mistakes = new Map();
  for (const mistake of state.mistakes || []) {
    if (mistake.resolved) continue;
    const key = `${mistake.type}|${mistake.group}|${mistake.dict}`;
    const weight = (mistake.count || 1) * Math.max(0.25, recencyDecayFactor(mistake.at, now));
    mistakes.set(key, (mistakes.get(key) || 0) + weight);
  }
  const lanes = new Map();
  for (const [key, lane] of Object.entries(state.weakness?.byLane || {})) {
    const [typeId, subcategoryId] = key.split('|');
    const byGroup = lanes.get(typeId) || new Map();
    byGroup.set(
      subcategoryId,
      weaknessLaneScore({ byLane: { [key]: lane } }, typeId, subcategoryId, { now }),
    );
    lanes.set(typeId, byGroup);
  }
  return ({ id, verb, formType }) => {
    const byGroup = lanes.get(formType);
    const laneScore = byGroup?.get(deriveWeaknessSubcategory(verb, formType)?.id) || 0;
    const unresolved = mistakes.size
      ? mistakes.get(`${formType}|${verb.group}|${verb.dict}`) || 0
      : 0;
    return (cardScores.get(id) || 0) + unresolved * 3 + laneScore * 1.4;
  };
}

export function ruleWeakScore(state, ruleId, options = {}) {
  const now = options.now || Date.now();
  const cards = state.cards || {};
  if (cards[ruleId]) return cardWeakScore(state, ruleId, null, null, { now });
  const typeId = typeIdFromCardId(ruleId);
  let score = 0;
  for (const [cardId, card] of Object.entries(cards)) {
    if (typeIdFromCardId(cardId) !== typeId) continue;
    score += cardMissTerms(card, now);
  }
  const unresolved = decayedMistakeCount(state.mistakes, now, (m) => m.type === typeId);
  return score + unresolved * 3;
}

export function weakTypeIdsForState(state, fallbackIds = []) {
  const scores = new Map();
  for (const rule of RULES) {
    const score = ruleWeakScore(state, rule.id);
    if (score > 0) scores.set(rule.type, (scores.get(rule.type) || 0) + score);
  }
  for (const m of state.mistakes || []) {
    if (!m.resolved && m.type) scores.set(m.type, (scores.get(m.type) || 0) + (m.count || 1) * 4);
  }
  for (const lane of rankedWeaknessLanes(state.weakness)) {
    if (lane.typeId) scores.set(lane.typeId, (scores.get(lane.typeId) || 0) + lane.score);
  }
  const ranked = [...scores.entries()]
    .filter(([id]) => ALL_CARD_TYPES.some((t) => t.id === id))
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
  if (ranked.length) return ranked.slice(0, 12);
  return (fallbackIds.length ? fallbackIds : TYPE_PACKS[0].typeIds).filter((id) =>
    ALL_CARD_TYPES.some((t) => t.id === id),
  );
}

export function pickWeakWeighted(pool, state) {
  const scored = pool.map((p) => ({
    ...p,
    weakScore: Number.isFinite(p.weakScore)
      ? p.weakScore
      : cardWeakScore(state, p.id || p.rule.id, p.verb, p.type || p.rule.type),
  }));
  if (!scored.some((p) => p.weakScore > 0)) return null;
  const weights = scored.map((p) => 1 + p.weakScore * p.weakScore);
  let r = Math.random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < scored.length; i++) {
    r -= weights[i];
    if (r <= 0) return scored[i];
  }
  return scored[scored.length - 1];
}

function buildWordFormCandidates(
  words,
  enabledTypes,
  prefs = DEFAULT_PREFS,
  ruleCandidates = null,
) {
  const readingPractice = (prefs.reviewStyle || DEFAULT_PREFS.reviewStyle) === 'reading';
  const pool = ruleCandidates || buildRuleCandidates(words, enabledTypes, prefs);
  const entries = [];
  const seen = new Set();
  const wordKeys = new Map();
  for (const { rule, candidates } of pool) {
    const type = readingPractice ? DICTIONARY_TYPE_ID : rule.type;
    if (!type) continue;
    const sourceType = readingPractice ? rule.type : null;
    for (const verb of candidates) {
      let keys = wordKeys.get(verb);
      if (!keys) {
        const wordId = wordSrsKey(verb);
        if (!wordId) continue;
        keys = { wordId, readingId: readingPractice ? `${wordId}|${DICTIONARY_TYPE_ID}` : null };
        wordKeys.set(verb, keys);
      }
      const id = keys.readingId || `${keys.wordId}|${type}`;
      const candidateKey = sourceType ? `${id}|${sourceType}` : id;
      if (seen.has(candidateKey)) continue;
      seen.add(candidateKey);
      entries.push({
        id,
        wordId: keys.wordId,
        practiceKey: candidateKey,
        verb,
        type,
        sourceType,
        formType: sourceType || type,
        formLabel: '',
        formAttempted: 0,
        selectionScore: 50,
        weakScore: 0,
        rule,
        ruleLabel: rule.label,
      });
    }
  }
  return entries;
}

function formPriority(typeId) {
  const index = TEXTBOOK_CORE_TYPE_IDS.indexOf(typeId);
  return index >= 0 ? index : TEXTBOOK_CORE_TYPE_IDS.length + 100;
}

function comparePracticePriority(wordLists) {
  const wordScores = new Map();
  const formScores = new Map();
  function score(entry) {
    if (!wordScores.has(entry.verb))
      wordScores.set(entry.verb, wordPriority(entry.verb, wordLists));
    if (!formScores.has(entry.type)) formScores.set(entry.type, formPriority(entry.type));
    return wordScores.get(entry.verb) * 100000 + formScores.get(entry.type);
  }
  return (a, b) => score(a) - score(b);
}

function reviewedCardCount(state = {}) {
  return Object.values(state.cards || {}).filter(
    (card) =>
      card &&
      ((Number(card.correct) || 0) + (Number(card.incorrect) || 0) + (Number(card.reps) || 0) > 0 ||
        Number(card.lastSeen) > 0),
  ).length;
}

function isSimpleBeginnerGodan(word) {
  const reading = String(word?.reading || word?.dict || '');
  if (!SIMPLE_GODAN_ENDINGS.test(reading)) return false;
  return word?.dict !== '行く' && reading !== 'いく';
}

function beginnerLadderStageIndex(entry) {
  return BEGINNER_LADDER_STAGES.findIndex((stage) => {
    if (entry.type !== stage.type || entry.verb?.group !== stage.group) return false;
    return stage.group !== 'godan' || isSimpleBeginnerGodan(entry.verb);
  });
}

function openBeginnerLadderStage(pool, state) {
  for (let index = 0; index < BEGINNER_LADDER_STAGES.length; index += 1) {
    const stageCandidates = pool.filter((entry) => beginnerLadderStageIndex(entry) === index);
    if (!stageCandidates.length) continue;
    if (!stageCandidates.some((entry) => state.cards?.[entry.id])) return index;
  }
  return -1;
}

function beginnerLadderSortScore(entry, openStage) {
  const stageIndex = beginnerLadderStageIndex(entry);
  if (stageIndex < 0) return BEGINNER_LADDER_STAGES.length + 1;
  if (openStage < 0) return stageIndex;
  if (stageIndex === openStage) return 0;
  return 1 + Math.abs(stageIndex - openStage);
}

function lastSeenForCandidate(state, entry) {
  return Number(state.cards?.[entry.id]?.lastSeen || 0);
}

function rotateReviewCandidates(candidates, state, options = {}) {
  // Maintain the same stable top eight without sorting candidates outside it.
  const ranked = [];
  for (const candidate of candidates) {
    const full = ranked.length === REVIEW_ROTATION_SIZE;
    if (full && options.rank(candidate, ranked[ranked.length - 1]) >= 0) continue;
    let index = ranked.length;
    while (index > 0 && options.rank(candidate, ranked[index - 1]) < 0) index--;
    ranked.splice(index, 0, candidate);
    if (full) ranked.pop();
  }
  ranked.sort(
    (a, b) =>
      lastSeenForCandidate(state, a) - lastSeenForCandidate(state, b) ||
      options.tie(a, b) ||
      options.comparePriority(a, b),
  );
  return ranked[0] || null;
}

function pickSkillReview(pool, state, options = {}) {
  const byStrength = (a, b) =>
    a.selectionScore - b.selectionScore ||
    b.weakScore - a.weakScore ||
    options.comparePriority(a, b);
  return rotateReviewCandidates(pool, state, {
    ...options,
    rank: options.rank || byStrength,
    tie: options.tie || byStrength,
  });
}

function pickFutureReview(pool, state, options = {}) {
  const byDue = (a, b) =>
    state.cards[a.id].nextReview - state.cards[b.id].nextReview || options.comparePriority(a, b);
  return rotateReviewCandidates(pool, state, {
    ...options,
    rank: options.rank || byDue,
    tie: options.tie || byDue,
  });
}

function pickDueReview(pool, state) {
  let chosen = pickWeakWeighted(pool, state);
  if (chosen || !pool.length) return chosen;
  const dueSoonest = [...pool].sort(
    (a, b) => state.cards[a.id].nextReview - state.cards[b.id].nextReview,
  );
  const slice = dueSoonest.slice(0, Math.min(5, dueSoonest.length));
  return slice[Math.floor(Math.random() * slice.length)] || null;
}

function pickRetryReview(pool, state) {
  return pickWeakWeighted(pool, state) || pool[Math.floor(Math.random() * pool.length)] || null;
}

function pickFreshReview(pool, options, openBeginnerStage) {
  const compare = (a, b) =>
    (a.selectionScore || 0) - (b.selectionScore || 0) ||
    (openBeginnerStage >= 0
      ? beginnerLadderSortScore(a, openBeginnerStage) -
        beginnerLadderSortScore(b, openBeginnerStage)
      : (b.weakScore || 0) - (a.weakScore || 0)) ||
    options.comparePriority(a, b);
  let best = null;
  for (const candidate of pool) {
    if (!best || compare(candidate, best) < 0) best = candidate;
  }
  return best;
}

function selectionReasonFor(candidate, bucket) {
  if (bucket === 'due') return 'Due review';
  if (bucket === 'retry') return 'Previously missed';
  if (bucket === 'skill') {
    const formLabel = candidate.formLabel;
    if (!candidate.formAttempted) {
      return formLabel ? `Introducing ${formLabel}` : 'New enabled form';
    }
    return formLabel ? `Strengthening ${formLabel}` : 'Strengthening enabled form';
  }
  if (bucket === 'fresh') return 'New enabled form';
  return 'Varied practice from enabled categories';
}

function selectionOriginFor(candidate, bucket, state = {}) {
  if (bucket === 'retry') return 'missed';
  return state.cards?.[candidate?.id] ? 'review' : 'new';
}

function withSelectionReason(candidate, bucket) {
  if (!candidate) return null;
  return {
    ...candidate,
    selectionBucket: bucket,
    selectionReason: selectionReasonFor(candidate, bucket),
  };
}

function formTypeFromCardId(cardId, state) {
  const typeId = typeIdFromCardId(cardId);
  if (typeId !== DICTIONARY_TYPE_ID) return typeId;
  const card = state.cards?.[cardId];
  const latestSource = Object.entries(card?.sourceTypeStats || {}).sort(
    ([leftType, left], [rightType, right]) =>
      (Number(right.lastAt) || 0) - (Number(left.lastAt) || 0) || leftType.localeCompare(rightType),
  )[0];
  return latestSource?.[0] || card?.sourceType || '';
}

export function selectNext(
  state,
  verbs,
  enabledTypes,
  lastCardId,
  prefs = DEFAULT_PREFS,
  ruleCandidates = null,
  options = {},
) {
  const now = Date.now();
  const minimalPairSet = getMinimalPairSet(prefs.minimalPairSetId);
  const candidates =
    ruleCandidates ||
    buildRuleCandidates(verbs, enabledTypes, prefs, {
      minimalPairSet,
    });
  const pool = buildWordFormCandidates(verbs, enabledTypes, prefs, candidates);
  if (!pool.length) return null;
  const alternatives = pool.filter((p) => p.practiceKey !== lastCardId);
  const avail = alternatives.length ? alternatives : pool;
  const formRows = buildFormStrengthRows(state);
  const formStrengths = new Map(formRows.map((row) => [row.typeId, row]));
  const weakScore = practiceWeaknessScorer(state, now);
  options = { ...options, comparePriority: comparePracticePriority(options.wordLists) };
  const retryIds = new Set(state.retryQueue || []);
  const retry = [];
  const due = [];
  const reviewed = [];
  const availableFresh = [];
  for (const p of avail) {
    const strength = formStrengths.get(p.formType);
    p.formLabel = strength?.label;
    p.formAttempted = strength?.attempted || 0;
    p.selectionScore = strength?.score ?? 50;
    p.weakScore = weakScore(p);
    if (retryIds.has(p.practiceKey)) retry.push(p);
    const card = state.cards[p.id];
    if (card) {
      reviewed.push(p);
      if (options.prioritizeDue && card.nextReview <= now) due.push(p);
    } else {
      availableFresh.push(p);
    }
  }
  const freshLimit = options.bonusMode ? bonusFreshCardLimit() : freshCardLimit();
  const canIntroduceFresh = newCardsIntroducedToday(state) < freshLimit;
  const fresh = canIntroduceFresh ? availableFresh : [];
  const categoryScores = options.preferWeakestCategory
    ? new Map(buildCategoryStrengthRows(formRows).map((row) => [row.categoryId, row.score]))
    : null;
  const categoryScore = (item) =>
    categoryScores?.get(practiceCategoryForType(item.formType)?.id) ?? 50;
  const future = reviewed.filter((p) => {
    const c = state.cards[p.id];
    return c && c.nextReview > now;
  });
  const nearDue = options.bonusMode
    ? future.filter((p) => state.cards[p.id].nextReview <= now + DAY)
    : [];
  const retryCandidateIds = new Set(retry.map((p) => p.practiceKey));
  const recentIds = new Set((options.recentCardIds || []).filter(Boolean));
  // Preserve the short beginner ladder within the selected Practice category.
  const beginnerLadderActive =
    options.beginnerLadder && reviewedCardCount(state) < BEGINNER_LADDER_CARD_COUNT;
  const skill = [...reviewed, ...fresh].filter(
    (p) => !retryCandidateIds.has(p.practiceKey) && (!beginnerLadderActive || p.formAttempted >= 3),
  );
  const hasReviewFallback = fresh.length || nearDue.length || future.length;
  // Keep recently shown skill cards out of rotation by card count (they reappear
  // roughly five cards later), not by wall-clock time.
  const readySkill = hasReviewFallback ? skill.filter((p) => !recentIds.has(p.practiceKey)) : skill;
  const openBeginnerStage = beginnerLadderActive ? openBeginnerLadderStage(pool, state) : -1;
  const lastTypeId =
    options.lastTypeId ||
    formTypeFromCardId((options.recentCardIds || []).find(Boolean) || lastCardId, state);
  const recentSequence = (options.recentCardIds || []).filter(Boolean);
  if (!recentSequence.length && lastCardId) recentSequence.push(lastCardId);
  let lastFormRun = 0;
  for (const id of recentSequence) {
    if (!lastTypeId || formTypeFromCardId(id, state) !== lastTypeId) break;
    lastFormRun += 1;
  }
  const recentWordKeys = new Set(
    [...recentIds, ...(options.recentWordKeys || [])]
      .map((id) => (String(id).includes('|') ? wordKeyFromCardId(id) : id))
      .filter(Boolean),
  );
  const dropRecent = (items) => items.filter((item) => !recentIds.has(item.practiceKey));
  const dropRecentWords = (items) => {
    const withoutRecent = dropRecent(items);
    const cardFiltered = withoutRecent.length ? withoutRecent : items;
    const wordFiltered = cardFiltered.filter((item) => !recentWordKeys.has(item.wordId));
    return wordFiltered.length ? wordFiltered : cardFiltered;
  };
  const avoidLastForm = (items) => {
    if (!lastTypeId) return items;
    const others = items.filter((item) => item.formType !== lastTypeId);
    if (!others.length) return items;
    // A form a full band below every alternative may repeat up to three cards.
    if (lastFormRun < MAX_FORM_RUN) {
      const bestScore = (pool) =>
        pool.reduce((min, item) => Math.min(min, item.selectionScore ?? 50), Infinity);
      const sameForm = items.filter((item) => item.formType === lastTypeId);
      if (sameForm.length && bestScore(sameForm) + SEVERE_FORM_GAP <= bestScore(others)) {
        return items;
      }
    }
    return others;
  };
  const vary = (items) => avoidLastForm(dropRecent(items));
  const differentForm = (item) => item.formType !== lastTypeId;
  const availableDifferentForm = (item) =>
    differentForm(item) && (!retryIds.has(item.practiceKey) || !recentIds.has(item.practiceKey));
  const atFormLimit = categoryScores && lastFormRun >= MAX_FORM_RUN;
  const enforceFormLimit =
    atFormLimit &&
    (reviewed.some(availableDifferentForm) ||
      fresh.some(availableDifferentForm) ||
      retry.some(availableDifferentForm));
  const withinFormLimit = (items, enforceLimit = enforceFormLimit) =>
    enforceLimit ? items.filter(differentForm) : items;
  const weakestCategoryCandidates = (items, preferVariety) => {
    const available = preferVariety ? dropRecent(items) : items;
    // At the repeat limit, the caller has already reserved different forms,
    // including those with recently shown cards.
    const rotated = atFormLimit ? available : avoidLastForm(available);
    const weakest = rotated.reduce((score, item) => Math.min(score, categoryScore(item)), Infinity);
    return rotated.filter((item) => categoryScore(item) === weakest);
  };
  const weakestWords = (items) => {
    // Establish exact-form eligibility before word variety and the top-eight
    // word rotation; a small weak form must not lose to an older strong form.
    let weakestScore = Infinity;
    for (const item of items) weakestScore = Math.min(weakestScore, item.selectionScore);
    const weakest = items.filter((item) => item.selectionScore === weakestScore);
    const varied = dropRecentWords(weakest);
    return varied.length ? varied : weakest;
  };
  // Apply variety filters only to buckets reached in priority order.
  const choose = (preferVariety) => {
    const withVariety = (items) => (preferVariety ? vary(items) : items);
    const preferOtherWords = (items) => (preferVariety ? dropRecentWords(items) : items);
    const varied = (items) => preferOtherWords(withVariety(items));
    const priority =
      withSelectionReason(pickDueReview(varied(due), state), 'due') ||
      withSelectionReason(pickRetryReview(varied(withinFormLimit(retry)), state), 'retry');
    if (priority) return priority;

    const categoryPool =
      categoryScores &&
      new Set(
        weakestCategoryCandidates(
          withinFormLimit([...reviewed, ...fresh]).filter(
            (item) => !retryIds.has(item.practiceKey),
          ),
          preferVariety,
        ),
      );
    const eligible = categoryPool
      ? (items) => items.filter((item) => categoryPool.has(item))
      : withVariety;
    return (
      withSelectionReason(
        pickSkillReview(weakestWords(eligible(readySkill)), state, options),
        'skill',
      ) ||
      withSelectionReason(
        pickFreshReview(preferOtherWords(eligible(fresh)), options, openBeginnerStage),
        'fresh',
      ) ||
      withSelectionReason(
        pickFutureReview(preferOtherWords(eligible(nearDue)), state, options),
        'varied',
      ) ||
      withSelectionReason(
        pickSkillReview(
          weakestWords(
            preferOtherWords(
              eligible(preferVariety ? [...nearDue, ...future, ...reviewed] : reviewed),
            ),
          ),
          state,
          options,
        ),
        'varied',
      )
    );
  };
  let chosen = choose(true) || choose(false);
  // Pacing is soft when the current selection has no usable reviewed card.
  if (!chosen && !canIntroduceFresh) {
    let freshFallback = availableFresh;
    if (categoryScores) {
      const eligible = withinFormLimit(
        availableFresh,
        atFormLimit && availableFresh.some(differentForm),
      );
      const preferred = weakestCategoryCandidates(eligible, true);
      freshFallback = preferred.length
        ? dropRecentWords(preferred)
        : weakestCategoryCandidates(eligible, false);
    }
    chosen = withSelectionReason(
      pickFreshReview(freshFallback, options, openBeginnerStage),
      'fresh',
    );
  }
  if (!chosen) return null;
  return {
    id: chosen.id,
    verb: chosen.verb,
    type: chosen.type,
    sourceType: chosen.sourceType,
    card: state.cards[chosen.id],
    ruleLabel: chosen.ruleLabel,
    selectionBucket: chosen.selectionBucket,
    selectionOrigin: selectionOriginFor(chosen, chosen.selectionBucket, state),
    selectionReason: chosen.selectionReason,
  };
}

// Build a Study card for a SPECIFIC word + form — used when "Practice this
// verb" is tapped in Check. Returns the same shape as selectNext (so it can be
// dropped straight into StudyView's `current`), or null when no rule covers
// this word/form, letting the caller fall back to normal selection. Matching
// on verbFilter([word]) rather than on the id string means the 行く exception
// and any other rule quirks resolve themselves.
export function buildFocusCard(state, word, type) {
  if (!word || !type) return null;
  if (type === DICTIONARY_TYPE_ID) {
    const sourceRule = RULES.find((r) => r.verbFilter([word]).length === 1);
    const id = cardIdFor(word, DICTIONARY_TYPE_ID);
    const card = state.cards[id];
    return sourceRule
      ? {
          id,
          verb: word,
          type: DICTIONARY_TYPE_ID,
          sourceType: sourceRule.type,
          card,
          ruleLabel: sourceRule.label,
          selectionOrigin: card ? 'review' : 'new',
        }
      : null;
  }
  const rule = RULES.find((r) => r.type === type && r.verbFilter([word]).length === 1);
  if (!rule) return null;
  const id = cardIdFor(word, rule.type);
  const card = state.cards[id];
  return {
    id,
    verb: word,
    type: rule.type,
    card,
    ruleLabel: rule.label,
    selectionOrigin: card ? 'review' : 'new',
  };
}

export function buildPracticePoolSummary(
  state,
  words,
  prefs = DEFAULT_PREFS,
  wordLists = [],
  options = {},
) {
  const filtered = filterWordsForStudyScope(words, state, prefs, wordLists, options);
  const enabled = reviewTypeIdsForState(state, enabledTypeIdsFor(state.enabledTypes));
  const now = Date.now();
  const activeTypes = new Set();
  const activeRules = buildRuleCandidates(filtered, enabled, prefs, { activeTypes: enabled });
  let prompts = 0;
  for (const { rule, candidates } of activeRules) {
    prompts += candidates.length;
    activeTypes.add(rule.type);
  }
  let due = 0,
    fresh = 0,
    weak = 0,
    mastered = 0;
  for (const { rule, candidates } of activeRules) {
    for (const word of candidates) {
      const id = cardIdFor(word, rule.type);
      const card = (state.cards || {})[id];
      if (!card) fresh++;
      else if (card.nextReview <= now) due++;
      if (cardWeakScore(state, id, word, rule.type) > 0) weak++;
      if (card && card.reps > 0 && getCardLevel(card) >= 4) mastered++;
    }
  }
  return {
    words: filtered.length,
    prompts,
    forms: activeTypes.size,
    rules: activeRules.length,
    due,
    fresh,
    weak,
    mastered,
  };
}

export function pickVerb(candidates, ruleId, verbStats) {
  const vs = verbStats || {};
  const withS = candidates.map((v) => {
    const s = (vs[v.dict] || {})[ruleId] || { seen: 0, incorrect: 0 };
    return { v, seen: s.seen, incorrect: s.incorrect };
  });
  const unseen = withS.filter((x) => x.seen === 0);
  if (unseen.length) return unseen[Math.floor(Math.random() * unseen.length)].v;
  const weights = withS.map((x) => x.incorrect + 1);
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < withS.length; i++) {
    r -= weights[i];
    if (r <= 0) return withS[i].v;
  }
  return withS[withS.length - 1].v;
}

export function fmtInterval(d) {
  if (!d) return 'new';
  if (d < 1) return '<1d';
  if (d < 30) return Math.round(d) + 'd';
  if (d < 365) return Math.round(d / 30) + 'mo';
  return (d / 365).toFixed(1) + 'y';
}

export const SRS_LEVELS = [
  {
    id: 0,
    name: 'Raw',
    sub: 'Not started',
    bg: 'bg-stone-100',
    text: 'text-stone-600',
    border: 'border-stone-200',
    dot: 'bg-stone-400',
  },
  {
    id: 1,
    name: 'Shard',
    sub: '1–3 day intervals',
    bg: 'bg-sky-50',
    text: 'text-sky-700',
    border: 'border-sky-200',
    dot: 'bg-sky-400',
  },
  {
    id: 2,
    name: 'Crystal',
    sub: '4–13 day intervals',
    bg: 'bg-indigo-50',
    text: 'text-indigo-700',
    border: 'border-indigo-200',
    dot: 'bg-indigo-500',
  },
  {
    id: 3,
    name: 'Gem',
    sub: '2–8 week intervals',
    bg: 'bg-teal-50',
    text: 'text-teal-700',
    border: 'border-teal-200',
    dot: 'bg-teal-500',
  },
  {
    id: 4,
    name: 'Jewel',
    sub: '2–6 month intervals',
    bg: 'bg-violet-50',
    text: 'text-violet-700',
    border: 'border-violet-200',
    dot: 'bg-violet-500',
  },
  {
    id: 5,
    name: 'Treasure',
    sub: '6+ month intervals',
    bg: 'bg-amber-50',
    text: 'text-amber-700',
    border: 'border-amber-200',
    dot: 'bg-amber-500',
  },
];

export function getCardLevel(card) {
  if (!card || card.reps === 0) return 0;
  const iv = card.interval;
  if (iv < 4) return 1;
  if (iv < 14) return 2;
  if (iv < 60) return 3;
  if (iv < 180) return 4;
  return 5;
}

export function referenceRuleIdFor(item, typeId) {
  return cardIdFor(item, typeId);
}

export function referenceProgressFor(state, item, typeId) {
  const ruleId = cardIdFor(item, typeId);
  const card = (state.cards || {})[ruleId];
  const level = getCardLevel(card);
  const levelInfo = SRS_LEVELS[level] || SRS_LEVELS[0];
  const correct = card?.correct || 0;
  const incorrect = card?.incorrect || 0;
  const reviews = correct + incorrect;
  if (!card || reviews === 0) {
    return {
      ruleId,
      level,
      status: 'new',
      label: 'New',
      tone: 'bg-stone-100 text-stone-700 border-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:border-stone-700',
      levelInfo,
      reviews,
      detail: 'Not practiced yet',
    };
  }
  const detail = `${correct}/${reviews} right`;
  if (level >= 4) {
    return {
      ruleId,
      level,
      status: 'mastered',
      label: 'Strong',
      tone: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/35 dark:text-emerald-300 dark:border-emerald-800',
      levelInfo,
      reviews,
      detail,
    };
  }
  if (incorrect > 0 && correct / reviews < 0.65) {
    return {
      ruleId,
      level,
      status: 'needs-practice',
      label: 'Needs practice',
      tone: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/35 dark:text-amber-300 dark:border-amber-800',
      levelInfo,
      reviews,
      detail,
    };
  }
  return {
    ruleId,
    level,
    status: 'learning',
    label: 'Building',
    tone: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/35 dark:text-indigo-300 dark:border-indigo-800',
    levelInfo,
    reviews,
    detail,
  };
}
