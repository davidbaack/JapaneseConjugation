import { describe, it, expect, vi } from 'vitest';
import { DEFAULT_PREFS } from '../data/defaults.js';
import {
  gradeCard,
  recordMistake,
  markMistakeResolved,
  normalizeWordLists,
  localDateKey,
  mergeState,
  mergeCloudState,
  getCardLevel,
  normalizeReferenceState,
  buildFocusCard,
  cardIdFor,
  practiceCardKey,
  recordPracticeRetry,
  wordKeyFromCardId,
  freshCardLimit,
  defaultState,
  bonusFreshCardLimit,
  selectNext,
  cardWeakScore,
  ruleWeakScore,
  SRS_SCHEMA_VERSION,
  gradeTransformationStats,
  mergeTransformationStats,
  DAY,
} from '../utils/storage.js';
import { conjugateItem } from '../utils/conjugator.js';
import { buildRuleCandidates } from '../utils/ruleCandidates.js';
import { filterWordsForStudyScope } from '../utils/vocabularyProgression.js';
import {
  ALL_CARD_TYPES,
  EVERYDAY_TYPE_IDS,
  LEGACY_BROAD_DEFAULT_TYPE_IDS,
  TEXTBOOK_CORE_TYPE_IDS,
} from '../data/conjugationTypes.js';
import {
  excludeFormFamilyFromReviewState,
  excludeWordFromReviewState,
  includeFormFamilyInReviewState,
  includeWordInReviewState,
  reviewTypeIdsForState,
} from '../utils/reviewScope.js';
import {
  defaultPracticeSelection,
  practiceSelectionForTopic,
  practiceSelectionForTypeIds,
} from '../utils/practiceSelection.js';
import { PRACTICE_CATEGORIES } from '../data/practiceTaxonomy.js';

const REGULAR_FORM_TYPE_IDS = PRACTICE_CATEGORIES.flatMap(({ typeIds }) => typeIds);
const CORE_FORM_TYPE_IDS = PRACTICE_CATEGORIES.find(
  (category) => category.id === 'core-forms',
).typeIds;

// Mock localStorage for storage tests (mergeState etc. are pure but defaultState references CONJ_TYPES)
// No localStorage calls in the functions we're testing — they're all pure.

describe('localDateKey', () => {
  it('returns a YYYY-MM-DD string', () => {
    const key = localDateKey();
    expect(key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('offsets by days correctly', () => {
    const today = new Date();
    const tomorrow = new Date(today.getTime() + DAY);
    const expected = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
    expect(localDateKey(1)).toBe(expected);
  });
});

describe('gradeCard', () => {
  it('starts fresh card at reps=1, interval=1 on correct', () => {
    const card = gradeCard(null, true);
    expect(card.reps).toBe(1);
    expect(card.interval).toBe(1);
    expect(card.correct).toBe(1);
    expect(card.incorrect).toBe(0);
    expect(card.nextReview).toBeGreaterThan(Date.now());
  });

  it('increments interval on second correct answer', () => {
    let card = gradeCard(null, true); // reps=1 interval=1
    card = gradeCard(card, true); // reps=2 interval=3
    expect(card.reps).toBe(2);
    expect(card.interval).toBe(3);
  });

  it('uses ease factor for third+ correct answer', () => {
    let card = gradeCard(null, true); // reps=1 interval=1
    card = gradeCard(card, true); // reps=2 interval=3
    card = gradeCard(card, true); // reps=3 interval=ceil(3 * 2.5) = 8
    expect(card.reps).toBe(3);
    expect(card.interval).toBe(Math.ceil(3 * 2.5));
  });

  it('resets reps to 0 and sets short interval on incorrect', () => {
    let card = gradeCard(null, true);
    card = gradeCard(card, true);
    card = gradeCard(card, false);
    expect(card.reps).toBe(0);
    expect(card.interval).toBe(0);
    expect(card.incorrect).toBe(1);
    // nextReview should be ~1 minute away
    expect(card.nextReview).toBeLessThan(Date.now() + 120000);
  });

  it('reduces ease on incorrect but not below 1.3', () => {
    let card = {
      ease: 1.4,
      interval: 5,
      reps: 2,
      nextReview: 0,
      correct: 2,
      incorrect: 0,
      lastSeen: 0,
    };
    card = gradeCard(card, false);
    // Math.max(1.3, 1.4 - 0.2) = Math.max(1.3, 1.2) = 1.3
    expect(card.ease).toBe(1.3);
  });

  it('tracks correct and incorrect counts across rounds', () => {
    let card = gradeCard(null, true);
    card = gradeCard(card, true);
    card = gradeCard(card, false);
    expect(card.correct).toBe(2);
    expect(card.incorrect).toBe(1);
  });

  it('accumulates recentMiss on misses and decays it with time and correct answers', () => {
    const now = Date.now();
    let card = gradeCard(null, false, now);
    expect(card.recentMiss).toBe(1);
    card = gradeCard(card, false, now);
    expect(card.recentMiss).toBe(2);
    // One half-life later the old misses count half before the new one lands.
    card = gradeCard(card, false, now + 14 * DAY);
    expect(card.recentMiss).toBeCloseTo(2, 5);
    // A correct answer recovers faster than time alone.
    card = gradeCard(card, true, now + 14 * DAY);
    expect(card.recentMiss).toBeCloseTo(1.2, 5);
  });

  it('caps recentMiss so one card cannot dominate weighted sampling', () => {
    const now = Date.now();
    let card = null;
    for (let i = 0; i < 12; i += 1) card = gradeCard(card, false, now);
    expect(card.recentMiss).toBe(6);
  });
});

describe('cardWeakScore', () => {
  const TABERU = { dict: '食べる', reading: 'たべる', meaning: 'to eat', group: 'ichidan' };
  const cardId = cardIdFor(TABERU, 'plain-past');

  it('scores a long-mastered card with old misses near zero', () => {
    const now = Date.now();
    const state = {
      ...defaultState(),
      cards: {
        [cardId]: {
          ease: 2.5,
          interval: 30,
          reps: 5,
          nextReview: now + 30 * DAY,
          correct: 20,
          incorrect: 6,
          lastSeen: now - 60 * DAY,
        },
      },
    };
    expect(cardWeakScore(state, cardId, TABERU, 'plain-past', { now })).toBeLessThan(1);
  });

  it('scores a card with fresh misses high', () => {
    const now = Date.now();
    const state = {
      ...defaultState(),
      cards: {
        [cardId]: {
          ease: 1.9,
          interval: 0,
          reps: 0,
          nextReview: now + 60000,
          correct: 1,
          incorrect: 2,
          recentMiss: 2,
          lastSeen: now,
        },
      },
    };
    expect(cardWeakScore(state, cardId, TABERU, 'plain-past', { now })).toBeGreaterThan(5);
  });

  it('decays stored recentMiss as time passes', () => {
    const now = Date.now();
    const state = {
      ...defaultState(),
      cards: {
        [cardId]: {
          ease: 1.9,
          interval: 0,
          reps: 0,
          nextReview: now + 60000,
          correct: 1,
          incorrect: 2,
          recentMiss: 2,
          lastSeen: now,
        },
      },
    };
    const fresh = cardWeakScore(state, cardId, TABERU, 'plain-past', { now });
    const later = cardWeakScore(state, cardId, TABERU, 'plain-past', { now: now + 28 * DAY });
    expect(later).toBeLessThan(fresh);
  });

  it('keeps ruleWeakScore consistent with cardWeakScore for an existing card', () => {
    const now = Date.now();
    const state = {
      ...defaultState(),
      cards: {
        [cardId]: {
          ease: 1.9,
          interval: 0,
          reps: 0,
          nextReview: now + 60000,
          correct: 1,
          incorrect: 2,
          recentMiss: 2,
          lastSeen: now,
        },
      },
    };
    expect(ruleWeakScore(state, cardId, { now })).toBeCloseTo(
      cardWeakScore(state, cardId, null, null, { now }),
      5,
    );
  });
});

describe('getCardLevel', () => {
  it('returns 0 for null or reps=0 card', () => {
    expect(getCardLevel(null)).toBe(0);
    expect(getCardLevel({ reps: 0, interval: 5 })).toBe(0);
  });

  it('returns 1 for interval < 4', () => {
    expect(getCardLevel({ reps: 1, interval: 1 })).toBe(1);
    expect(getCardLevel({ reps: 1, interval: 3 })).toBe(1);
  });

  it('returns 2 for interval 4-13', () => {
    expect(getCardLevel({ reps: 2, interval: 4 })).toBe(2);
    expect(getCardLevel({ reps: 2, interval: 13 })).toBe(2);
  });

  it('returns 3 for interval 14-59', () => {
    expect(getCardLevel({ reps: 3, interval: 14 })).toBe(3);
    expect(getCardLevel({ reps: 3, interval: 59 })).toBe(3);
  });

  it('returns 4 for interval 60-179', () => {
    expect(getCardLevel({ reps: 4, interval: 60 })).toBe(4);
    expect(getCardLevel({ reps: 4, interval: 179 })).toBe(4);
  });

  it('returns 5 for interval >= 180', () => {
    expect(getCardLevel({ reps: 5, interval: 180 })).toBe(5);
    expect(getCardLevel({ reps: 5, interval: 365 })).toBe(5);
  });
});

describe('recordMistake', () => {
  const item = { dict: '食べる', reading: 'たべる', meaning: 'to eat', group: 'ichidan' };

  it('adds a new mistake entry', () => {
    const result = recordMistake([], item, 'plain-past', null, 'たべた', 'たべた');
    expect(result).toHaveLength(1);
    expect(result[0].dict).toBe('食べる');
    expect(result[0].type).toBe('plain-past');
    expect(result[0].count).toBe(1);
  });

  it('increments count for duplicate mistakes', () => {
    let mistakes = recordMistake([], item, 'plain-past', null, 'wrong', 'たべた');
    mistakes = recordMistake(mistakes, item, 'plain-past', null, 'wrong2', 'たべた');
    expect(mistakes).toHaveLength(1);
    expect(mistakes[0].count).toBe(2);
  });

  it('keeps separate entries for different types', () => {
    let mistakes = recordMistake([], item, 'plain-past', null, 'x', 'たべた');
    mistakes = recordMistake(mistakes, item, 'te-form', null, 'y', 'たべて');
    expect(mistakes).toHaveLength(2);
  });

  it('tags transformation mistakes as a distinct practice dimension', () => {
    const result = recordMistake(
      [],
      item,
      'polite-present',
      'plain-past-negative',
      'たべます',
      'たべます',
      {
        dimension: 'transformation',
        sourceType: 'plain-past-negative',
        targetType: 'polite-present',
        direction: 'forward',
      },
    );
    expect(result[0]).toMatchObject({
      dimension: 'transformation',
      sourceType: 'plain-past-negative',
      targetType: 'polite-present',
      direction: 'forward',
    });
  });

  it('caps at 50 mistakes', () => {
    let mistakes = [];
    for (let i = 0; i < 55; i++) {
      const fakeItem = { dict: `verb${i}`, reading: `v${i}`, meaning: 'x', group: 'godan' };
      mistakes = recordMistake(mistakes, fakeItem, 'plain-past', null, 'x', 'y');
    }
    expect(mistakes.length).toBe(50);
  });
});

describe('transformation stats', () => {
  it('tracks attempts separately by source, target, pair, and direction', () => {
    const stats = gradeTransformationStats(null, {
      correct: true,
      sourceType: 'plain-past-negative',
      targetType: 'polite-present',
      direction: 'forward',
    });

    expect(stats.attempted).toBe(1);
    expect(stats.correct).toBe(1);
    expect(stats.bySource['plain-past-negative'].attempted).toBe(1);
    expect(stats.byTarget['polite-present'].correct).toBe(1);
    expect(stats.byPair['plain-past-negative->polite-present'].attempted).toBe(1);
    expect(stats.byDirection.forward.correct).toBe(1);
  });

  it('merges transformation stats without dropping cloud-only buckets', () => {
    const local = gradeTransformationStats(null, {
      correct: true,
      sourceType: 'te-form',
      targetType: 'plain-negative',
      direction: 'forward',
    });
    const cloud = gradeTransformationStats(null, {
      correct: false,
      sourceType: 'polite-present',
      targetType: 'dictionary',
      direction: 'reverse',
    });

    const merged = mergeTransformationStats(local, cloud);

    expect(merged.attempted).toBe(2);
    expect(merged.correct).toBe(1);
    expect(merged.byPair['te-form->plain-negative'].attempted).toBe(1);
    expect(merged.byPair['polite-present->dictionary'].attempted).toBe(1);
    expect(merged.byDirection.forward.correct).toBe(1);
    expect(merged.byDirection.reverse.correct).toBe(0);
  });
});

describe('markMistakeResolved', () => {
  it('marks a specific mistake as resolved', () => {
    const item = { dict: '食べる', reading: 'たべる', meaning: 'to eat', group: 'ichidan' };
    let mistakes = recordMistake([], item, 'plain-past', null, 'x', 'たべた');
    const key = mistakes[0].key;
    mistakes = markMistakeResolved(mistakes, key);
    expect(mistakes[0].resolved).toBe(true);
    expect(mistakes[0].resolvedAt).toBeDefined();
  });

  it('does not affect other mistakes', () => {
    const item = { dict: '食べる', reading: 'たべる', meaning: 'to eat', group: 'ichidan' };
    let mistakes = recordMistake([], item, 'plain-past', null, 'x', 'たべた');
    mistakes = recordMistake(mistakes, item, 'te-form', null, 'y', 'たべて');
    const keyToResolve = mistakes[0].key;
    mistakes = markMistakeResolved(mistakes, keyToResolve);
    expect(mistakes[0].resolved).toBe(true);
    expect(mistakes[1].resolved).toBe(false);
  });
});

describe('normalizeWordLists', () => {
  it('drops retired repair drill lists without touching learner lists', () => {
    expect(
      normalizeWordLists([
        null,
        { id: 'repair-drill', name: 'Repair', wordKeys: ['ichidan:\u98df\u3079\u308b'] },
        {
          id: 'learner-list',
          name: 'Learner List',
          wordKeys: ['godan:\u66f8\u304f', 'godan:たす', 'suru:回する', 'suru:はんかする'],
        },
      ]),
    ).toEqual([
      {
        id: 'learner-list',
        name: 'Learner List',
        wordKeys: ['godan:\u66f8\u304f', 'godan:回す', 'suru:けんかする'],
      },
    ]);
  });
});

describe('normalizeReferenceState', () => {
  it('returns empty arrays for empty input', () => {
    const result = normalizeReferenceState({});
    expect(result.recentSearches).toEqual([]);
    expect(result.history).toEqual([]);
  });

  it('trims and filters blank searches', () => {
    const result = normalizeReferenceState({ recentSearches: ['  food  ', '', '  ', 'eat'] });
    expect(result.recentSearches).toEqual(['food', 'eat']);
  });

  it('filters invalid history entries', () => {
    const result = normalizeReferenceState({
      history: [
        { dict: '食べる', reading: 'たべる', group: 'ichidan' },
        { dict: null, reading: 'x', group: 'godan' }, // invalid: no dict
        null,
      ],
    });
    expect(result.history).toHaveLength(1);
  });

  it('preserves selected reference context', () => {
    const result = normalizeReferenceState({
      selected: { dict: 'kaku', reading: 'kaku', meaning: 'to write', group: 'godan' },
    });
    expect(result.selected).toMatchObject({ dict: 'kaku', group: 'godan' });
  });

  it('deduplicates weak reference rule pins', () => {
    const result = normalizeReferenceState({
      weakRules: [
        { key: 'godan|te-form', group: 'godan', typeId: 'te-form', label: 'Godan te-form' },
        { key: 'godan|te-form', group: 'godan', typeId: 'te-form', label: 'Duplicate' },
        { key: '', group: 'godan', typeId: 'plain-past' },
      ],
    });
    expect(result.weakRules).toHaveLength(1);
    expect(result.weakRules[0]).toMatchObject({ key: 'godan|te-form', typeId: 'te-form' });
  });
});

describe('mergeState', () => {
  it('returns base defaults when called with null', () => {
    const state = mergeState(null, null);
    expect(state).toHaveProperty('cards');
    expect(state).toHaveProperty('enabledTypes');
    expect(state).toHaveProperty('practiceSelection');
    expect(state).toHaveProperty('practiceStats');
    expect(state).toHaveProperty('mistakes');
    expect(Array.isArray(state.enabledTypes)).toBe(true);
    expect(state.enabledTypes.length).toBeGreaterThan(0);
  });

  it('starts new learners on the Core forms category', () => {
    const state = defaultState();
    expect(state.enabledTypes).toEqual(CORE_FORM_TYPE_IDS);
    expect(state.enabledTypes).not.toContain('masu-stem');
    expect(state.enabledTypes).not.toContain('request-kudasai');
    expect(state.enabledTypes).not.toContain('permission');
    expect(state.enabledTypes).not.toContain('obligation');
    expect(state.enabledTypes).not.toContain('progressive-past');
    expect(state.enabledTypes).not.toContain('potential-polite-past');
    expect(state.enabledTypes).not.toContain('passive');
    expect(state.enabledTypes).not.toContain('causative');
    expect(state.enabledTypes).not.toContain('command-nasai');
    expect(state.enabledTypes).not.toContain('passive-polite-past-negative');
    expect(state.enabledTypes).not.toContain('short-causative');
    expect(state.enabledTypes).not.toContain('short-causative-passive-polite-past-negative');
  });

  it('preserves an explicit all-forms scope', () => {
    const allTypeIds = ALL_CARD_TYPES.map((t) => t.id);
    const practiceSelection = practiceSelectionForTypeIds(allTypeIds, defaultPracticeSelection());
    const state = mergeState({ schemaVersion: SRS_SCHEMA_VERSION, practiceSelection }, null);
    expect(new Set(state.enabledTypes)).toEqual(new Set(REGULAR_FORM_TYPE_IDS));
    expect(state.enabledTypes).not.toContain('masu-stem');
  });

  it('derives enabled forms from the canonical selection instead of a saved compatibility list', () => {
    const practiceSelection = practiceSelectionForTypeIds(
      ['plain-past', 'adj-plain-past'],
      defaultPracticeSelection(),
    );
    const state = mergeState(
      {
        schemaVersion: SRS_SCHEMA_VERSION,
        enabledTypes: ['plain-past', 'masu-stem', 'adj-plain-past'],
        practiceSelection,
      },
      null,
    );

    expect(state.enabledTypes).toEqual([
      ...CORE_FORM_TYPE_IDS,
      ...PRACTICE_CATEGORIES.find(({ id }) => id === 'adjectives').typeIds,
    ]);
  });

  it('hydrates the category selected by a topic launch', () => {
    const practiceSelection = practiceSelectionForTypeIds(
      ['conditional-tara', 'conditional-nara'],
      practiceSelectionForTopic('conditional'),
    );
    const state = mergeState({ schemaVersion: SRS_SCHEMA_VERSION, practiceSelection }, null);
    expect(state.practiceSelection.selectedCategoryIds).toEqual(['conditionals']);
    expect(state.enabledTypes).toEqual([
      'conditional-tara',
      'negative-conditional-tara',
      'conditional-ba',
      'negative-conditional-ba',
    ]);
  });

  it('preserves saved cards from the current SRS schema', () => {
    const word = { dict: '食べる', reading: 'たべる', meaning: 'to eat', group: 'ichidan' };
    const cardId = cardIdFor(word, 'plain-past');
    const saved = {
      schemaVersion: SRS_SCHEMA_VERSION,
      cards: {
        [cardId]: {
          reps: 3,
          interval: 8,
          ease: 2.5,
          nextReview: 9999999999999,
          correct: 3,
          incorrect: 0,
          lastSeen: 1,
        },
      },
    };
    const state = mergeState(saved, null);
    expect(state.cards[cardId].reps).toBe(3);
  });

  it('rejects unsupported saved schemas without mutating the source', () => {
    for (const schemaVersion of [undefined, 3, 99]) {
      const saved = { schemaVersion, cards: { 'ichidan|plain-past': { reps: 3 } } };
      expect(() => mergeState(saved)).toThrow(/schema/);
      expect(saved.cards['ichidan|plain-past'].reps).toBe(3);
    }
  });

  it('uses sessionOverride for session', () => {
    const override = { reviewed: 5, correct: 3, skipped: 1 };
    const state = mergeState(null, override);
    expect(state.session).toEqual({ ...defaultState().session, ...override });
    expect(override).toEqual({ reviewed: 5, correct: 3, skipped: 1 });
  });

  it('completes partial current-schema session fields without changing saved progress', () => {
    const saved = {
      ...defaultState(),
      session: { reviewed: 12, correct: 9, retainedNote: 'keep this field' },
    };
    const before = JSON.stringify(saved);
    const state = mergeState(saved);
    expect(state.session).toEqual({
      ...defaultState().session,
      reviewed: 12,
      correct: 9,
      retainedNote: 'keep this field',
    });
    expect(state.session.recentOutcomes).toEqual([]);
    expect(state.session.mistakePatterns).toEqual({});
    expect(JSON.stringify(saved)).toBe(before);
    expect(state.practiceStats).toEqual(saved.practiceStats);
  });

  it('backfills optional current-schema areas without losing saved session totals', () => {
    const saved = {
      schemaVersion: SRS_SCHEMA_VERSION,
      cards: {},
      session: { ...defaultState().session, reviewed: 12, correct: 9 },
    };
    const state = mergeState(saved);
    expect(state.readiness).toEqual({ byRule: {} });
    expect(state.session.reviewed).toBe(12);
    expect(state.session.correct).toBe(9);
  });
});

describe('mergeCloudState', () => {
  it('does not revive the legacy broad default during cloud merges', () => {
    const merged = mergeCloudState(
      { cards: {}, verbStats: {}, mistakes: [], enabledTypes: EVERYDAY_TYPE_IDS },
      { cards: {}, verbStats: {}, mistakes: [], enabledTypes: LEGACY_BROAD_DEFAULT_TYPE_IDS },
    );
    expect(merged.enabledTypes).toEqual(CORE_FORM_TYPE_IDS);
  });

  it('merges concurrent persistent selections deterministically', () => {
    const allTypeIds = ALL_CARD_TYPES.map((t) => t.id);
    const merged = mergeCloudState(
      {
        schemaVersion: SRS_SCHEMA_VERSION,
        cards: {},
        verbStats: {},
        mistakes: [],
        practiceSelection: practiceSelectionForTopic('volitional'),
      },
      {
        schemaVersion: SRS_SCHEMA_VERSION,
        cards: {},
        verbStats: {},
        mistakes: [],
        practiceSelection: practiceSelectionForTypeIds(allTypeIds),
      },
    );
    expect(new Set(merged.enabledTypes)).toEqual(new Set(REGULAR_FORM_TYPE_IDS));
  });

  it('merges reading source-form stats when choosing the newer SRS card', () => {
    const word = {
      dict: '\u66f8\u304f',
      reading: '\u304b\u304f',
      meaning: 'to write',
      group: 'godan',
    };
    const cardId = cardIdFor(word, 'dictionary');
    const merged = mergeCloudState(
      {
        schemaVersion: SRS_SCHEMA_VERSION,
        cards: {
          [cardId]: {
            reps: 1,
            interval: 1,
            nextReview: 1000,
            lastSeen: 1000,
            correct: 1,
            incorrect: 0,
            sourceTypeStats: {
              'plain-past': { correct: 1, incorrect: 0, lastAt: 1000 },
            },
          },
        },
        verbStats: {},
        mistakes: [],
        enabledTypes: ['plain-past'],
      },
      {
        schemaVersion: SRS_SCHEMA_VERSION,
        cards: {
          [cardId]: {
            reps: 2,
            interval: 3,
            nextReview: 2000,
            lastSeen: 2000,
            correct: 2,
            incorrect: 0,
            sourceTypeStats: {
              'te-form': { correct: 0, incorrect: 1, lastAt: 1500 },
            },
          },
        },
        verbStats: {},
        mistakes: [],
        enabledTypes: ['plain-past'],
      },
    );

    expect(merged.cards[cardId].reps).toBe(2);
    expect(merged.cards[cardId].sourceTypeStats).toMatchObject({
      'plain-past': { correct: 1, incorrect: 0, lastAt: 1000 },
      'te-form': { correct: 0, incorrect: 1, lastAt: 1500 },
    });
  });

  it('merges readiness dimensions from both devices', () => {
    const merged = mergeCloudState(
      {
        schemaVersion: SRS_SCHEMA_VERSION,
        cards: {},
        verbStats: {},
        mistakes: [],
        enabledTypes: ['plain-past'],
        readiness: {
          byRule: {
            'ichidan|plain-past': {
              production: { attempted: 1, correct: 1, totalResponseMs: 5000 },
            },
          },
        },
      },
      {
        schemaVersion: SRS_SCHEMA_VERSION,
        cards: {},
        verbStats: {},
        mistakes: [],
        enabledTypes: ['plain-past'],
        readiness: {
          byRule: {
            'ichidan|plain-past': {
              recognition: { attempted: 2, correct: 1, totalResponseMs: 12000 },
            },
          },
        },
      },
    );

    expect(merged.readiness.byRule['ichidan|plain-past'].production.attempted).toBe(1);
    expect(merged.readiness.byRule['ichidan|plain-past'].recognition.attempted).toBe(2);
  });

  it('merges Lab-only Rush stats without creating SRS history', () => {
    const merged = mergeCloudState(
      {
        schemaVersion: SRS_SCHEMA_VERSION,
        cards: {},
        verbStats: {},
        mistakes: [],
        enabledTypes: ['plain-past'],
        game: {
          played: 1,
          bestScore: 400,
          bestCombo: 4,
          byType: {
            'plain-past': { attempted: 3, correct: 2, incorrect: 1, lastAt: 200 },
          },
          byWord: {
            'ichidan:\u98df\u3079\u308b': {
              dict: '\u98df\u3079\u308b',
              reading: '\u305f\u3079\u308b',
              meaning: 'to eat',
              group: 'ichidan',
              attempted: 3,
              correct: 2,
              incorrect: 1,
              lastAt: 200,
            },
          },
        },
      },
      {
        schemaVersion: SRS_SCHEMA_VERSION,
        cards: {},
        verbStats: {},
        mistakes: [],
        enabledTypes: ['plain-past'],
        game: {
          played: 2,
          bestScore: 300,
          bestCombo: 5,
          byType: {
            'te-form': { attempted: 2, correct: 0, incorrect: 2, lastAt: 300 },
          },
          byWord: {
            'godan:\u66f8\u304f': {
              dict: '\u66f8\u304f',
              reading: '\u304b\u304f',
              meaning: 'to write',
              group: 'godan',
              attempted: 2,
              correct: 0,
              incorrect: 2,
              lastAt: 300,
            },
          },
        },
      },
    );

    expect(merged.cards).toEqual({});
    expect(merged.verbStats).toEqual({});
    expect(merged.game.played).toBe(2);
    expect(merged.game.bestScore).toBe(400);
    expect(merged.game.bestCombo).toBe(5);
    expect(merged.game.byType['plain-past']).toMatchObject({ attempted: 3, incorrect: 1 });
    expect(merged.game.byType['te-form']).toMatchObject({ attempted: 2, incorrect: 2 });
    expect(merged.game.byWord['ichidan:\u98df\u3079\u308b'].dict).toBe('\u98df\u3079\u308b');
    expect(merged.game.byWord['godan:\u66f8\u304f'].dict).toBe('\u66f8\u304f');
  });
});

describe('buildFocusCard', () => {
  const state = defaultState();

  it('gives built-in and custom duplicate words the same SRS card id', () => {
    const builtIn = { dict: '食べる', reading: 'たべる', meaning: 'to eat', group: 'ichidan' };
    const custom = { ...builtIn, meaning: 'custom gloss' };
    expect(cardIdFor(custom, 'plain-past')).toBe(cardIdFor(builtIn, 'plain-past'));
  });

  it('builds a card matching the word group and requested form', () => {
    const word = { dict: '食べる', reading: 'たべる', meaning: 'to eat', group: 'ichidan' };
    const card = buildFocusCard(state, word, 'plain-past');
    expect(card).toMatchObject({
      id: cardIdFor(word, 'plain-past'),
      verb: word,
      type: 'plain-past',
    });
  });

  it('uses the shared word-form key even when an exception rule supplies the answer', () => {
    const iku = { dict: '行く', reading: 'いく', meaning: 'to go', group: 'godan' };
    const card = buildFocusCard(state, iku, 'plain-past');
    expect(card.id).toBe(cardIdFor(iku, 'plain-past'));
  });

  it('uses the same word-form key shape for non-exception forms', () => {
    const iku = { dict: '行く', reading: 'いく', meaning: 'to go', group: 'godan' };
    const card = buildFocusCard(state, iku, 'polite-present');
    expect(card.id).toBe(cardIdFor(iku, 'polite-present'));
  });

  it('returns null when no rule covers the word/form', () => {
    const word = { dict: '食べる', reading: 'たべる', meaning: 'to eat', group: 'ichidan' };
    expect(buildFocusCard(state, word, 'adj-plain-past')).toBeNull();
    expect(buildFocusCard(state, null, 'plain-past')).toBeNull();
  });
});

describe('selectNext never serves an unconjugatable (blank) card', () => {
  // short-causative-passive is empty for ichidan/す-godan/する verbs.
  const ICHIDAN = [{ dict: '食べる', reading: 'たべる', meaning: 'to eat', group: 'ichidan' }];
  const GODAN = [{ dict: '書く', reading: 'かく', meaning: 'to write', group: 'godan' }];
  const enabled = ['short-causative-passive'];
  const freshState = () => ({ enabledTypes: enabled, cards: {}, verbStats: {}, session: {} });

  for (const skipDuplicateForms of [true, false]) {
    it(`returns no card for an ichidan verb when only the empty form is enabled (skipDuplicateForms=${skipDuplicateForms})`, () => {
      const card = selectNext(freshState(), ICHIDAN, enabled, null, { skipDuplicateForms });
      expect(card).toBeNull();
    });
  }

  it('still serves a valid card for a godan verb with the same form (skipDuplicateForms=false)', () => {
    const card = selectNext(freshState(), GODAN, enabled, null, { skipDuplicateForms: false });
    expect(card).not.toBeNull();
    expect(conjugateItem(card.verb, card.type)).toBe('かかされる');
  });
});

describe('word-form SRS selection', () => {
  const TABERU = { dict: '食べる', reading: 'たべる', meaning: 'to eat', group: 'ichidan' };
  const KAKU = { dict: '書く', reading: 'かく', meaning: 'to write', group: 'godan' };
  const YOMU = {
    dict: '\u8aad\u3080',
    reading: '\u3088\u3080',
    meaning: 'to read',
    group: 'godan',
  };
  const SURU = {
    dict: '\u3059\u308b',
    reading: '\u3059\u308b',
    meaning: 'to do',
    group: 'suru',
  };
  const IKU = {
    dict: '\u884c\u304f',
    reading: '\u3044\u304f',
    meaning: 'to go',
    group: 'godan',
  };
  const KAU = {
    dict: '\u8cb7\u3046',
    reading: '\u304b\u3046',
    meaning: 'to buy',
    group: 'godan',
  };

  it('keeps exclusion state separate from word-form SRS history', () => {
    const dueCardId = cardIdFor(TABERU, 'plain-past');
    const dueCard = {
      reps: 3,
      interval: 8,
      ease: 2.5,
      nextReview: 1,
      correct: 3,
      incorrect: 1,
      lastSeen: 1,
    };
    const state = { ...defaultState(), cards: { [dueCardId]: dueCard } };
    const excluded = excludeWordFromReviewState(state, TABERU);

    expect(excluded.cards[dueCardId]).toEqual(dueCard);
    expect(filterWordsForStudyScope([TABERU], excluded, DEFAULT_PREFS, [])).toEqual([]);

    const restored = includeWordInReviewState(excluded, TABERU);
    expect(restored.cards[dueCardId]).toEqual(dueCard);
    expect(filterWordsForStudyScope([TABERU], restored, DEFAULT_PREFS, [])).toEqual([TABERU]);
  });

  it('suspends and restores form families without deleting card history', () => {
    const dueCardId = cardIdFor(TABERU, 'plain-past');
    const state = {
      ...defaultState(),
      cards: {
        [dueCardId]: {
          reps: 2,
          interval: 3,
          ease: 2.5,
          nextReview: 1,
          correct: 2,
          incorrect: 0,
          lastSeen: 1,
        },
      },
    };

    const excluded = excludeFormFamilyFromReviewState(state, 'te-ta-sound-changes');
    expect(reviewTypeIdsForState(excluded, ['plain-past', 'te-form', 'plain-negative'])).toEqual([
      'plain-negative',
    ]);
    expect(excluded.cards[dueCardId]).toEqual(state.cards[dueCardId]);

    const restored = includeFormFamilyInReviewState(excluded, 'te-ta-sound-changes');
    expect(reviewTypeIdsForState(restored, ['plain-past', 'te-form'])).toEqual([
      'plain-past',
      'te-form',
    ]);
    expect(restored.cards[dueCardId]).toEqual(state.cards[dueCardId]);
  });

  it('normalizes the retired te-form/stem family id to Te/Ta Sound Changes', () => {
    const state = excludeFormFamilyFromReviewState(defaultState(), 'te-form-stem');

    expect(state.reviewScope.excludedFormFamilyIds).toEqual(['te-ta-sound-changes']);
    expect(reviewTypeIdsForState(state, ['plain-past', 'te-form', 'plain-negative'])).toEqual([
      'plain-negative',
    ]);
  });

  it('does not prioritize due cards in default continuous Practice', () => {
    const dueCardId = cardIdFor(TABERU, 'plain-past');
    const state = {
      ...defaultState(),
      cards: {
        [dueCardId]: {
          reps: 1,
          interval: 1,
          ease: 2.5,
          nextReview: 1,
          correct: 1,
          incorrect: 0,
          lastSeen: 1,
        },
      },
    };
    const card = selectNext(state, [TABERU, KAKU], ['plain-past'], null, DEFAULT_PREFS);
    expect(card.id).toBe(cardIdFor(KAKU, 'plain-past'));
    expect(card.selectionOrigin).toBe('new');
    expect(card.selectionReason).toBe('Strengthening Plain Past');
  });

  it('can still schedule due cards by exact word-form card id when explicitly requested', () => {
    const dueCardId = cardIdFor(TABERU, 'plain-past');
    const state = {
      ...defaultState(),
      cards: {
        [dueCardId]: {
          reps: 1,
          interval: 1,
          ease: 2.5,
          nextReview: 1,
          correct: 1,
          incorrect: 0,
          lastSeen: 1,
        },
      },
    };
    const card = selectNext(state, [TABERU, KAKU], ['plain-past'], null, DEFAULT_PREFS, null, {
      prioritizeDue: true,
    });
    expect(card.id).toBe(dueCardId);
    expect(card.type).toBe('plain-past');
    expect(card.verb).toBe(TABERU);
    expect(card.selectionOrigin).toBe('review');
    expect(card.selectionReason).toBe('Due review');
  });

  it('surfaces retryQueue cards before fresh fallback until they are cleared', () => {
    const retryCardId = cardIdFor(TABERU, 'plain-past');
    const state = {
      ...defaultState(),
      retryQueue: [retryCardId],
      cards: {
        [retryCardId]: {
          reps: 0,
          interval: 0,
          ease: 2.3,
          nextReview: Date.now() + DAY,
          correct: 0,
          incorrect: 1,
          lastSeen: 1,
        },
      },
    };

    const card = selectNext(state, [TABERU, KAKU], ['plain-past'], null, DEFAULT_PREFS);

    expect(card.id).toBe(retryCardId);
    expect(card.verb).toBe(TABERU);
    expect(card.selectionOrigin).toBe('missed');
    expect(card.selectionReason).toBe('Previously missed');
  });

  it.each([0, 0.5, 0.99, 0.999999])(
    'retries only the missed reading source at random draw %s',
    (draw) => {
      const id = cardIdFor(TABERU, 'dictionary');
      const missed = { id, type: 'dictionary', sourceType: 'plain-past' };
      const state = {
        ...defaultState(),
        cards: { [id]: gradeCard(null, false) },
        retryQueue: [practiceCardKey(missed)],
      };
      const random = vi.spyOn(Math, 'random').mockReturnValue(draw);
      try {
        const card = selectNext(state, [TABERU], ['plain-past', 'te-form'], null, {
          ...DEFAULT_PREFS,
          reviewStyle: 'reading',
        });
        expect(card.sourceType).toBe('plain-past');
        expect(card.selectionReason).toBe('Previously missed');
        expect(wordKeyFromCardId(practiceCardKey(card))).toBe(wordKeyFromCardId(id));
      } finally {
        random.mockRestore();
      }
    },
  );

  it('keeps another reading source available while the exact missed prompt is delayed', () => {
    const id = cardIdFor(TABERU, 'dictionary');
    const pastKey = practiceCardKey({ id, type: 'dictionary', sourceType: 'plain-past' });
    const state = {
      ...defaultState(),
      cards: { [id]: gradeCard(null, false) },
      retryQueue: [pastKey],
    };
    const prefs = { ...DEFAULT_PREFS, reviewStyle: 'reading' };
    const other = selectNext(state, [TABERU], ['plain-past', 'te-form'], pastKey, prefs, null, {
      recentCardIds: [pastKey],
    });
    expect(other.sourceType).toBe('te-form');
    expect(other.selectionBucket).not.toBe('retry');
    const retry = selectNext(
      state,
      [TABERU],
      ['plain-past', 'te-form'],
      practiceCardKey(other),
      prefs,
    );
    expect(retry.sourceType).toBe('plain-past');
    expect(retry.selectionReason).toBe('Previously missed');
  });

  it('does not transfer a filtered-out reading retry to an enabled source', () => {
    const id = cardIdFor(TABERU, 'dictionary');
    const state = {
      ...defaultState(),
      cards: { [id]: gradeCard(null, false) },
      retryQueue: [practiceCardKey({ id, type: 'dictionary', sourceType: 'plain-past' })],
    };
    const card = selectNext(state, [TABERU], ['te-form'], null, {
      ...DEFAULT_PREFS,
      reviewStyle: 'reading',
    });
    expect(card.sourceType).toBe('te-form');
    expect(card.selectionBucket).not.toBe('retry');
    expect(state.retryQueue).toHaveLength(1);
  });

  it('preserves source-specific Reading corrections through stale merges and newer misses', () => {
    const id = cardIdFor(TABERU, 'dictionary');
    const pastKey = practiceCardKey({ id, type: 'dictionary', sourceType: 'plain-past' });
    const teKey = practiceCardKey({ id, type: 'dictionary', sourceType: 'te-form' });
    const firstMiss = recordMistake([], TABERU, 'dictionary', 'plain-past', 'x', 'たべる', {
      now: 1000,
    });
    const mistakes = recordMistake(firstMiss, TABERU, 'dictionary', 'te-form', 'x', 'たべる', {
      now: 1100,
    });
    const pastMistakeKey = firstMiss[0].key;
    const stale = { ...defaultState(), retryQueue: [pastKey, teKey], mistakes };
    const corrected = {
      ...stale,
      retryQueue: [teKey],
      mistakes: markMistakeResolved(mistakes, pastMistakeKey, { now: 2000 }),
    };
    // A correction is newer than both the original miss and a concurrent miss
    // that happened before the matching correct answer.
    const earlierMiss = {
      ...stale,
      mistakes: recordMistake(mistakes, TABERU, 'dictionary', 'plain-past', 'x', 'たべる', {
        now: 1500,
      }),
    };
    for (const previous of [stale, earlierMiss]) {
      for (const [left, right] of [
        [corrected, previous],
        [previous, corrected],
      ]) {
        const merged = mergeCloudState(left, right);
        expect(merged.retryQueue).toEqual([teKey]);
        expect(merged.mistakes.find((m) => m.promptType === 'plain-past').resolved).toBe(true);
        expect(merged.mistakes.find((m) => m.promptType === 'te-form').resolved).toBe(false);
      }
    }
    const laterMiss = {
      ...stale,
      mistakes: recordMistake(
        corrected.mistakes,
        TABERU,
        'dictionary',
        'plain-past',
        'x',
        'たべる',
        {
          now: 3000,
        },
      ),
    };
    for (const [left, right] of [
      [corrected, laterMiss],
      [laterMiss, corrected],
    ]) {
      const merged = mergeCloudState(left, right);
      expect(new Set(merged.retryQueue)).toEqual(new Set([pastKey, teKey]));
      expect(merged.mistakes.find((m) => m.promptType === 'plain-past').resolved).toBe(false);
    }
  });

  it('keeps the 20 most recent unresolved misses in either snapshot order', () => {
    let older = defaultState();
    for (let i = 0; i < 20; i += 1) {
      older = {
        ...older,
        ...recordPracticeRetry(older, `card-${i}`, {
          at: i + 1,
          eventId: `miss-${i}`,
          correct: false,
        }),
      };
    }
    const latest = {
      ...defaultState(),
      ...recordPracticeRetry(defaultState(), 'zzz-newest', {
        at: 21,
        eventId: 'newest-miss',
        correct: false,
      }),
    };
    const expected = ['zzz-newest', ...older.retryQueue.slice(0, 19)];
    expect(mergeCloudState(older, latest).retryQueue).toEqual(expected);
    expect(mergeCloudState(latest, older).retryQueue).toEqual(expected);
  });

  it('uses dictionary target cards for reading practice without adding dictionary to core', () => {
    const card = selectNext(defaultState(), [TABERU], ['plain-past'], null, {
      ...DEFAULT_PREFS,
      reviewStyle: 'reading',
    });
    expect(TEXTBOOK_CORE_TYPE_IDS).not.toContain('dictionary');
    expect(card.id).toBe(cardIdFor(TABERU, 'dictionary'));
    expect(card.type).toBe('dictionary');
    expect(card.sourceType).toBe('plain-past');
  });

  it('introduces new review cards by textbook word order before form order', () => {
    const earlyWord = {
      ...KAKU,
      lesson: 3,
      lessons: [3],
      minnaLesson: 5,
    };
    const laterWord = {
      ...TABERU,
      lesson: 12,
      lessons: [12],
      minnaLesson: 13,
    };
    const card = selectNext(
      defaultState(),
      [laterWord, earlyWord],
      ['te-form', 'plain-past'],
      null,
      DEFAULT_PREFS,
    );

    expect(card.verb).toBe(earlyWord);
    expect(card.selectionReason).toBe('Introducing Plain Past');
  });

  it('ladders fresh Core Warmup through regular ichidan and godan before irregulars', () => {
    const words = [SURU, IKU, KAU, TABERU, KAKU];
    const enabled = ['plain-past', 'plain-negative', 'polite-present'];
    let state = defaultState();
    let lastCardId = null;
    const seen = [];

    for (let i = 0; i < 5; i += 1) {
      const card = selectNext(state, words, enabled, lastCardId, DEFAULT_PREFS, null, {
        beginnerLadder: true,
      });
      expect(card).toBeTruthy();
      seen.push(card);
      lastCardId = card.id;
      state = {
        ...state,
        cards: {
          ...state.cards,
          [card.id]: {
            reps: 1,
            interval: 1,
            ease: 2.5,
            nextReview: Date.now() + DAY,
            correct: 1,
            incorrect: 0,
            lastSeen: i + 1,
            introducedDate: localDateKey(),
          },
        },
      };
    }

    expect(seen[0].verb.group).toBe('ichidan');
    expect(seen[0].type).toBe('plain-past');
    expect(seen[1].verb.group).toBe('ichidan');
    expect(seen[1].type).toBe('plain-negative');
    expect(seen.some((card) => card.verb.group === 'godan' && card.verb.dict !== IKU.dict)).toBe(
      true,
    );
    expect(seen.map((card) => card.verb.group)).not.toContain('suru');
    expect(seen.map((card) => card.verb.dict)).not.toContain(IKU.dict);
  });

  it('uses the fresh-card budget without stopping continuous Practice in an eligible scope', () => {
    expect(freshCardLimit()).toBe(60);
    expect(bonusFreshCardLimit()).toBe(30);
    const introduced = {};
    for (let i = 0; i < 60; i += 1) {
      introduced[`synthetic-${i}`] = {
        introducedDate: localDateKey(),
        reps: 1,
        interval: 1,
        ease: 2.5,
        nextReview: Date.now() + DAY,
        correct: 1,
        incorrect: 0,
      };
    }
    const words = [TABERU, KAKU];
    const forms = ['te-form'];
    const select = (cards, last = null, scope = words) =>
      selectNext({ ...defaultState(), cards }, scope, forms, last, DEFAULT_PREFS);
    const reviewed = cardIdFor(TABERU, forms[0]);
    const alternative = cardIdFor(KAKU, forms[0]);
    const reviewedCard = introduced['synthetic-59'];
    delete introduced['synthetic-59'];

    expect(select(introduced)?.id).toBeTruthy();
    const atLimit = { ...introduced, 'another-introduction': reviewedCard };
    expect(select(atLimit)?.id).toBeTruthy();
    const withReviewed = { ...introduced, [reviewed]: reviewedCard };
    expect(select(withReviewed)?.id).toBe(reviewed);
    expect(select(withReviewed, reviewed)?.id).toBe(alternative);
    expect(select(atLimit, null, [])).toBeNull();
  });

  it('prefers the lowest-strength enabled exact form after retry handling', () => {
    const now = Date.now();
    const weakPast = cardIdFor(TABERU, 'plain-negative');
    const strongTe = cardIdFor(KAKU, 'te-form');
    const state = {
      ...defaultState(),
      cards: {
        [weakPast]: {
          reps: 3,
          interval: 8,
          ease: 2.3,
          nextReview: now + DAY,
          correct: 1,
          incorrect: 4,
          lastSeen: now - DAY,
        },
        [strongTe]: {
          reps: 3,
          interval: 8,
          ease: 2.5,
          nextReview: now + DAY,
          correct: 5,
          incorrect: 0,
          lastSeen: now - DAY,
        },
      },
    };

    const card = selectNext(
      state,
      [TABERU, KAKU],
      ['plain-negative', 'te-form'],
      null,
      DEFAULT_PREFS,
    );

    expect(card.type).toBe('plain-negative');
    expect(card.selectionReason).toBe('Strengthening Plain Negative');
  });

  it('surfaces a neutral new form ahead of a higher-strength started form', () => {
    const now = Date.now();
    const strongTe = cardIdFor(KAKU, 'te-form');
    const state = {
      ...defaultState(),
      cards: {
        [strongTe]: {
          reps: 5,
          interval: 8,
          ease: 2.5,
          nextReview: now + DAY,
          correct: 5,
          incorrect: 0,
          lastSeen: now - DAY,
        },
      },
    };

    // An unanswered exact form starts neutral and can precede a strong form.
    const card = selectNext(state, [TABERU, KAKU], ['te-form', 'volitional'], null, DEFAULT_PREFS);

    expect(card.type).toBe('volitional');
    expect(card.selectionReason).toBe('Introducing Plain Volitional');
  });

  it('separates sibling forms and selects the lowest meter before rotating words', () => {
    const now = Date.now();
    const weakPastId = cardIdFor(TABERU, 'plain-past');
    const strongTeId = cardIdFor(KAKU, 'te-form');
    const state = {
      ...defaultState(),
      cards: {
        [weakPastId]: {
          correct: 0,
          incorrect: 5,
          reps: 0,
          recentMiss: 0,
          nextReview: now + DAY,
          lastSeen: now,
        },
        [strongTeId]: {
          correct: 20,
          incorrect: 0,
          reps: 20,
          recentMiss: 0,
          nextReview: now + DAY,
          lastSeen: 1,
        },
      },
    };
    const types = ['plain-past', 'te-form'];
    const candidates = buildRuleCandidates([TABERU, KAKU], types, DEFAULT_PREFS).map(
      ({ rule, candidates: words }) => ({
        rule,
        candidates: words.filter((word) => word === (rule.type === 'plain-past' ? TABERU : KAKU)),
      }),
    );
    const card = selectNext(state, [TABERU, KAKU], types, null, DEFAULT_PREFS, candidates, {
      // Word variety must not discard the sole candidate of a weaker form.
      recentWordKeys: [weakPastId],
    });

    expect(card.id).toBe(weakPastId);
    expect(card.selectionReason).toBe('Strengthening Plain Past');

    const fallback = selectNext(state, [TABERU, KAKU], types, null, DEFAULT_PREFS, candidates, {
      // When every candidate is recent, fallback still respects the meters.
      recentCardIds: [weakPastId, strongTeId],
    });
    expect(fallback.id).toBe(weakPastId);
  });

  it('ranks reading cards by their exact source form rather than dictionary target', () => {
    const state = {
      ...defaultState(),
      cards: {
        [cardIdFor(TABERU, 'dictionary')]: {
          correct: 20,
          incorrect: 5,
          nextReview: Date.now() + DAY,
          sourceTypeStats: {
            'te-form': { correct: 20, incorrect: 0 },
            'plain-past': { correct: 0, incorrect: 5 },
          },
        },
      },
    };
    const card = selectNext(state, [TABERU, KAKU], ['te-form', 'plain-past'], null, {
      ...DEFAULT_PREFS,
      reviewStyle: 'reading',
    });

    expect(card.type).toBe('dictionary');
    expect(card.sourceType).toBe('plain-past');
    expect(card.selectionReason).toBe('Strengthening Plain Past');
  });

  it('uses the category meter before comparing individual forms in regular Practice', () => {
    const state = defaultState();
    for (const typeId of CORE_FORM_TYPE_IDS) {
      state.cards[cardIdFor(TABERU, typeId)] =
        typeId === 'plain-past' ? { correct: 0, incorrect: 100 } : { correct: 100, incorrect: 0 };
    }
    state.cards[cardIdFor(TABERU, 'te-form')] = { correct: 0, incorrect: 2 };
    const types = ['plain-past', 'te-form'];
    expect(selectNext(state, [TABERU], types, null).type).toBe('plain-past');
    expect(
      selectNext(state, [TABERU], types, null, DEFAULT_PREFS, null, {
        preferWeakestCategory: true,
      }).type,
    ).toBe('te-form');
  });

  it.each(['reviewed', 'fresh', 'recent'])(
    'rotates out of the weakest category after three cards when the alternative is %s',
    (alternative) => {
      const weakType = 'potential';
      const otherType = 'plain-past';
      const words = [TABERU, KAKU, YOMU, KAU];
      const recentRun = words.slice(0, 3).map((word) => cardIdFor(word, weakType));
      const otherId = cardIdFor(KAU, otherType);
      const state = defaultState();
      for (const word of words) {
        state.cards[cardIdFor(word, weakType)] = { correct: 0, incorrect: 10 };
      }
      if (alternative !== 'fresh') state.cards[otherId] = { correct: 20, incorrect: 0 };

      const types = [weakType, otherType];
      const candidates = buildRuleCandidates(words, types, DEFAULT_PREFS).map((entry) =>
        entry.rule.type === otherType ? { ...entry, candidates: [KAU] } : entry,
      );
      const selectAfter = (recentCardIds) =>
        selectNext(state, words, types, recentCardIds[0], DEFAULT_PREFS, candidates, {
          preferWeakestCategory: true,
          recentCardIds,
        });

      expect(selectAfter(recentRun.slice(0, 2)).type).toBe(weakType);
      const history = alternative === 'recent' ? [...recentRun, otherId] : recentRun;
      expect(selectAfter(history).id).toBe(otherId);
      expect(
        selectNext(state, words, [weakType], recentRun[0], DEFAULT_PREFS, null, {
          preferWeakestCategory: true,
          recentCardIds: recentRun,
        }).id,
      ).toBe(cardIdFor(KAU, weakType));
    },
  );

  it('rotates ordinary repeats before comparing category strength', () => {
    const state = defaultState();
    const lastCardId = cardIdFor(TABERU, 'potential');
    state.cards[lastCardId] = { correct: 1, incorrect: 2 };
    const card = selectNext(
      state,
      [TABERU, KAKU],
      ['potential', 'plain-past'],
      lastCardId,
      DEFAULT_PREFS,
      null,
      { preferWeakestCategory: true },
    );
    expect(card.type).toBe('plain-past');
  });

  it('defers a same-form retry at the limit and keeps another-form retry first', () => {
    const recentCardIds = [TABERU, KAKU, YOMU].map((word) => cardIdFor(word, 'potential'));
    const sameFormRetry = cardIdFor(KAU, 'potential');
    const otherForm = cardIdFor(KAU, 'plain-past');
    const state = defaultState();
    state.retryQueue = [sameFormRetry];
    const selectWith = (types, history = recentCardIds) =>
      selectNext(state, [TABERU, KAKU, YOMU, KAU], types, history[0], DEFAULT_PREFS, null, {
        preferWeakestCategory: true,
        recentCardIds: history,
      });

    const types = ['potential', 'plain-past'];
    expect(selectWith(types, recentCardIds.slice(0, 2)).id).toBe(sameFormRetry);
    expect(selectWith(types).type).toBe('plain-past');
    expect(selectWith(['potential']).id).toBe(sameFormRetry);
    state.retryQueue = [sameFormRetry, otherForm];
    expect(selectWith(types)).toMatchObject({ id: otherForm, selectionBucket: 'retry' });
  });

  it('rotates forms when the soft pacing fallback introduces a fresh card', () => {
    const state = defaultState();
    const introducedDate = localDateKey();
    for (let i = 0; i < freshCardLimit(); i += 1) {
      state.cards[`outside-scope-${i}|potential`] = { correct: 0, incorrect: 10, introducedDate };
    }
    const recentCardIds = [TABERU, KAKU, YOMU].map((word) => cardIdFor(word, 'potential'));
    const select = (types) =>
      selectNext(state, [TABERU, KAKU, YOMU, KAU], types, recentCardIds[0], DEFAULT_PREFS, null, {
        preferWeakestCategory: true,
        recentCardIds,
      });

    expect(select(['potential', 'plain-past'])).toMatchObject({
      type: 'plain-past',
      selectionBucket: 'fresh',
    });
    expect(select(['potential']).id).toBe(cardIdFor(KAU, 'potential'));
  });

  it('keeps reading practice available for one word with multiple source forms', () => {
    const id = cardIdFor(TABERU, 'dictionary');
    const state = {
      ...defaultState(),
      cards: {
        [id]: {
          correct: 2,
          incorrect: 1,
          nextReview: Date.now() + DAY,
          sourceTypeStats: {
            'te-form': { correct: 2, incorrect: 0, lastAt: 1 },
            'plain-past': { correct: 0, incorrect: 1, lastAt: 2 },
          },
        },
      },
    };
    const card = selectNext(
      state,
      [TABERU],
      ['te-form', 'plain-past'],
      id,
      { ...DEFAULT_PREFS, reviewStyle: 'reading' },
      null,
      { recentCardIds: [id] },
    );

    expect(card).not.toBeNull();
    expect(card.id).toBe(id);
    expect(card.sourceType).toBe('plain-past');
  });

  it('scores saved lanes once as reading word-form candidates multiply', () => {
    let historyReads = 0;
    const recent = [{ id: 'recent-miss', at: Date.now(), correct: false }];
    const lane = {
      attempted: 1,
      correct: 0,
      incorrect: 1,
      get recent() {
        historyReads += 1;
        return recent;
      },
    };
    const words = Array.from({ length: 24 }, (_, index) => ({
      ...TABERU,
      dict: `食べる${index}`,
    }));
    const state = {
      ...defaultState(),
      weakness: { byLane: { 'te-form|ichidan': lane } },
    };
    const card = selectNext(state, words, ['te-form', 'plain-past'], null, {
      ...DEFAULT_PREFS,
      reviewStyle: 'reading',
    });

    expect(card.sourceType).toBe('te-form');
    // Retained history work is bounded by lanes, not the 48 source candidates.
    expect(historyReads).toBeLessThan(20);
  });

  it('avoids repeating the same exact form when a comparable form is available', () => {
    const now = Date.now();
    const weakPast = cardIdFor(TABERU, 'plain-negative');
    const otherFamily = cardIdFor(KAKU, 'te-form');
    const state = {
      ...defaultState(),
      cards: {
        [weakPast]: {
          reps: 3,
          interval: 8,
          ease: 2.3,
          nextReview: now + DAY,
          correct: 2,
          incorrect: 3,
          lastSeen: now - DAY,
        },
        [otherFamily]: {
          reps: 3,
          interval: 8,
          ease: 2.3,
          nextReview: now + DAY,
          correct: 2,
          incorrect: 3,
          lastSeen: now - DAY,
        },
      },
    };

    const card = selectNext(
      state,
      [TABERU, KAKU],
      ['plain-negative', 'te-form'],
      weakPast,
      DEFAULT_PREFS,
      null,
      {
        recentCardIds: [weakPast],
      },
    );

    expect(card.id).toBe(otherFamily);
  });

  it('keeps a stubborn weak card from outranking a lower exact-form meter', () => {
    const now = Date.now();
    const reviewed = (overrides) => ({
      ease: 2.3,
      interval: 8,
      nextReview: now + DAY,
      recentMiss: 0,
      lastSeen: now - DAY,
      ...overrides,
    });
    const weakCardId = cardIdFor(TABERU, 'te-form');
    const state = {
      ...defaultState(),
      cards: {
        // This exact form is strong overall despite one repeatedly missed word.
        [cardIdFor(KAKU, 'te-form')]: reviewed({ reps: 5, correct: 19, incorrect: 0 }),
        [weakCardId]: reviewed({ reps: 0, correct: 1, incorrect: 4, recentMiss: 4 }),
        // Plain Negative has a lower meter and must be selected first.
        [cardIdFor(TABERU, 'plain-negative')]: reviewed({ reps: 3, correct: 3, incorrect: 1 }),
        [cardIdFor(KAKU, 'plain-negative')]: reviewed({ reps: 3, correct: 3, incorrect: 1 }),
      },
    };

    const card = selectNext(
      state,
      [TABERU, KAKU],
      ['plain-negative', 'te-form'],
      null,
      DEFAULT_PREFS,
    );

    expect(card.type).toBe('plain-negative');
    expect(card.id).not.toBe(weakCardId);
  });

  it('never lets card weakness outrank a genuinely weak exact form', () => {
    const now = Date.now();
    const reviewed = (overrides) => ({
      ease: 2.3,
      interval: 8,
      nextReview: now + DAY,
      recentMiss: 0,
      lastSeen: now - DAY,
      ...overrides,
    });
    const state = {
      ...defaultState(),
      cards: {
        // A maxed-out weak word cannot lower the shared exact-form meter.
        [cardIdFor(KAKU, 'te-form')]: reviewed({ reps: 5, correct: 21, incorrect: 1 }),
        [cardIdFor(TABERU, 'te-form')]: reviewed({
          reps: 0,
          correct: 1,
          incorrect: 2,
          recentMiss: 6,
        }),
        [cardIdFor(TABERU, 'plain-negative')]: reviewed({ reps: 3, correct: 3, incorrect: 2 }),
        [cardIdFor(KAKU, 'plain-negative')]: reviewed({ reps: 3, correct: 3, incorrect: 2 }),
      },
    };

    const card = selectNext(
      state,
      [TABERU, KAKU],
      ['plain-negative', 'te-form'],
      null,
      DEFAULT_PREFS,
    );

    expect(card.type).toBe('plain-negative');
  });

  it('repeats a severely weak exact form with a different word instead of deferring it', () => {
    const now = Date.now();
    const lastCardId = cardIdFor(TABERU, 'plain-negative');
    const weakBasics = (overrides = {}) => ({
      ease: 1.9,
      interval: 0,
      reps: 0,
      nextReview: now + DAY,
      correct: 1,
      incorrect: 3,
      recentMiss: 3,
      lastSeen: now - DAY,
      ...overrides,
    });
    const state = {
      ...defaultState(),
      cards: {
        [lastCardId]: weakBasics(),
        [cardIdFor(KAKU, 'plain-negative')]: weakBasics(),
        [cardIdFor(KAKU, 'te-form')]: {
          ease: 2.5,
          interval: 8,
          reps: 3,
          nextReview: now + DAY,
          correct: 3,
          incorrect: 1,
          recentMiss: 0,
          lastSeen: now - DAY,
        },
      },
    };

    const card = selectNext(
      state,
      [TABERU, KAKU],
      ['plain-negative', 'te-form'],
      lastCardId,
      DEFAULT_PREFS,
      null,
      { recentCardIds: [lastCardId] },
    );

    expect(card.id).toBe(cardIdFor(KAKU, 'plain-negative'));
  });

  it('caps severe-weakness exact-form repeats at three consecutive cards', () => {
    const now = Date.now();
    const weakBasics = (overrides = {}) => ({
      ease: 1.9,
      interval: 0,
      reps: 0,
      nextReview: now + DAY,
      correct: 1,
      incorrect: 3,
      recentMiss: 3,
      lastSeen: now - DAY,
      ...overrides,
    });
    const recentRun = [
      cardIdFor(YOMU, 'plain-negative'),
      cardIdFor(KAKU, 'plain-negative'),
      cardIdFor(TABERU, 'plain-negative'),
    ];
    const state = {
      ...defaultState(),
      cards: {
        [recentRun[0]]: weakBasics(),
        [recentRun[1]]: weakBasics(),
        [recentRun[2]]: weakBasics(),
        [cardIdFor(KAU, 'plain-negative')]: weakBasics(),
        [cardIdFor(KAU, 'te-form')]: {
          ease: 2.5,
          interval: 8,
          reps: 3,
          nextReview: now + DAY,
          correct: 3,
          incorrect: 1,
          recentMiss: 0,
          lastSeen: now - DAY,
        },
      },
    };

    const card = selectNext(
      state,
      [TABERU, KAKU, YOMU, KAU],
      ['plain-negative', 'te-form'],
      recentRun[0],
      DEFAULT_PREFS,
      null,
      { recentCardIds: recentRun },
    );

    expect(card.id).toBe(cardIdFor(KAU, 'te-form'));
  });

  it('moves to fresh material instead of looping recently reviewed weak cards', () => {
    const now = Date.now();
    const weakFutureCard = (lastSeen) => ({
      reps: 1,
      interval: 1,
      ease: 2.3,
      nextReview: now + DAY,
      correct: 1,
      incorrect: 3,
      lastSeen,
    });
    const state = {
      ...defaultState(),
      cards: {
        [cardIdFor(TABERU, 'plain-past')]: weakFutureCard(now - 1000),
        [cardIdFor(KAKU, 'plain-past')]: weakFutureCard(now - 2000),
      },
    };

    const card = selectNext(
      state,
      [TABERU, KAKU, YOMU],
      ['plain-past'],
      null,
      DEFAULT_PREFS,
      null,
      {
        recentCardIds: [cardIdFor(TABERU, 'plain-past'), cardIdFor(KAKU, 'plain-past')],
      },
    );

    expect(card.id).toBe(cardIdFor(YOMU, 'plain-past'));
  });

  it('rotates future review away from recently seen weak cards when no fresh cards remain', () => {
    const now = Date.now();
    const recentWeakCard = (lastSeen) => ({
      reps: 1,
      interval: 1,
      ease: 2.3,
      nextReview: now + DAY,
      correct: 1,
      incorrect: 3,
      lastSeen,
    });
    const olderReviewedCard = {
      reps: 3,
      interval: 8,
      ease: 2.5,
      nextReview: now + 2 * DAY,
      correct: 3,
      incorrect: 0,
      lastSeen: now - DAY,
    };
    const state = {
      ...defaultState(),
      cards: {
        [cardIdFor(TABERU, 'plain-past')]: recentWeakCard(now - 1000),
        [cardIdFor(KAKU, 'plain-past')]: recentWeakCard(now - 2000),
        [cardIdFor(YOMU, 'plain-past')]: olderReviewedCard,
      },
    };

    const card = selectNext(
      state,
      [TABERU, KAKU, YOMU],
      ['plain-past'],
      null,
      DEFAULT_PREFS,
      null,
      {
        recentCardIds: [cardIdFor(TABERU, 'plain-past'), cardIdFor(KAKU, 'plain-past')],
      },
    );

    expect(card.id).toBe(cardIdFor(YOMU, 'plain-past'));
  });

  it('moves to available material instead of ping-ponging session-recent due cards', () => {
    const dueCard = {
      reps: 1,
      interval: 1,
      ease: 2.5,
      nextReview: 1,
      correct: 0,
      incorrect: 0,
      lastSeen: 0,
    };
    const taberuPast = cardIdFor(TABERU, 'plain-past');
    const kakuPast = cardIdFor(KAKU, 'plain-past');
    const state = {
      ...defaultState(),
      cards: {
        [taberuPast]: dueCard,
        [kakuPast]: dueCard,
      },
    };

    const card = selectNext(
      state,
      [TABERU, KAKU, YOMU],
      ['plain-past'],
      null,
      DEFAULT_PREFS,
      null,
      {
        recentCardIds: [taberuPast, kakuPast],
      },
    );

    expect(card.id).toBe(cardIdFor(YOMU, 'plain-past'));
  });

  it('moves to available material instead of ping-ponging session-recent retry cards', () => {
    const now = Date.now();
    const retryCard = {
      reps: 0,
      interval: 0,
      ease: 2.3,
      nextReview: now + 60000,
      correct: 0,
      incorrect: 1,
      lastSeen: now,
    };
    const taberuPast = cardIdFor(TABERU, 'plain-past');
    const kakuPast = cardIdFor(KAKU, 'plain-past');
    const state = {
      ...defaultState(),
      cards: {
        [taberuPast]: retryCard,
        [kakuPast]: retryCard,
      },
      retryQueue: [taberuPast, kakuPast],
    };

    const card = selectNext(
      state,
      [TABERU, KAKU, YOMU],
      ['plain-past'],
      null,
      DEFAULT_PREFS,
      null,
      {
        recentCardIds: [taberuPast, kakuPast],
      },
    );

    expect(card.id).toBe(cardIdFor(YOMU, 'plain-past'));
  });
});
