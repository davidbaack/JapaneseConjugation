import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  IconChevronDown,
  IconFlame,
  IconList,
  IconSearch,
  IconStar,
  IconCheck,
  IconVolume,
  IconSpark,
  IconRefresh,
  IconX,
} from '../components/Icons.jsx';
import ScriptDisplay from '../components/ScriptDisplay.jsx';
import { ConjugationBreakdown } from '../components/ConjugationBreakdown.jsx';
import { kanaToRomaji } from '../utils/romaji.js';
import { playPronunciation } from '../utils/speech.js';
import { isAdjective } from '../utils/conjugator.js';
import { practiceCategoryForType, regularPracticeTypeIds } from '../data/practiceTaxonomy.js';
import { GROUP_NAMES } from '../utils/conjugatorExplain.js';
import { normalizeReferenceState } from '../utils/storage.js';
import { formDisplay, promptDisplay } from '../utils/display.js';
import { exerciseEnglishForForm } from '../utils/exerciseMeaning.js';
import { buildFormationKeysHash } from '../utils/formationKeys.js';
import { callGemini, aiSystemFromPrefs, AI_COACH_SYSTEM } from '../utils/gemini.js';
import { DEFAULT_PREFS } from '../data/defaults.js';
import { groupAliasText, groupDisplayLabel } from '../utils/groupDisplay.js';
import { ruMasuDiagnostic } from '../utils/ruVerbDiagnostics.js';

// Pure helpers now live in utils/referenceHelpers.js; re-export them so existing
// importers (CheckView, ListsViewSub, tests) keep working, and import the ones
// this component uses directly.
export * from '../utils/referenceHelpers.js';
import {
  FAVORITES_LIST_NAME,
  wordKeyLocal,
  searchWords,
  surfaceFormForLocal,
  formLookupCandidates,
  hasAmbiguousExactLookup,
  adHocReferenceCandidates,
  formRows,
  referenceRows,
  findFavoritesList,
  favoriteListHasWord,
  toggleFavoriteInLists,
  focusWordInLists,
  focusPracticePrefsForWord,
  referenceWithSearch,
  referenceWithHistory,
  referenceWithSelected,
  referenceRuleTarget,
  compareReferenceRuleTarget,
  referencePracticePrefsForTarget,
  referenceWithWeakRule,
  referenceHasWeakRule,
  weakReferencePracticeTarget,
} from '../utils/referenceHelpers.js';
import {
  practiceSelectionForTypeIds,
  updateStatePracticeSelection,
} from '../utils/practiceSelection.js';

function lookupMatchKey(match) {
  return match
    ? `${wordKeyLocal(match.word)}|${match.type.id}|${match.matchKind}|${match.answer}|${
        match.surface || ''
      }`
    : '';
}

function lookupMatchDisplay(match, practicePrefs) {
  if (!match) return null;
  if (match.matchKind === 'variant') {
    return {
      main: match.surface || match.answer,
      sub: match.canonicalSurface ? `Standard: ${match.canonicalSurface}` : '',
      lang: 'ja',
    };
  }
  return formDisplay(match.answer, practicePrefs, match.word, match.type.id);
}

function isDictionaryLookupQuery(query, word) {
  const raw = String(query || '').trim();
  if (!raw || !word) return false;
  const lower = raw.toLowerCase();
  return (
    raw === word.dict || raw === word.reading || lower === kanaToRomaji(word.reading).toLowerCase()
  );
}

const LOOKUP_EXAMPLES = ['食べる', '書く', '食べた', '食べられる', '静か'];

export default function ReferenceViewSub({
  state,
  setState,
  verbs,
  adjectives,
  wordLists = [],
  setWordLists,
  geminiKey,
  practicePrefs = DEFAULT_PREFS,
  setPracticePrefs,
  setTab,
  practiceWord,
  initialLookup = null,
  onOpenTool,
}) {
  const [query, setQuery] = useState(() => initialLookup?.query || '');
  const [selected, setSelected] = useState(() =>
    initialLookup
      ? [...verbs, ...adjectives].find((word) => wordKeyLocal(word) === initialLookup.wordKey) ||
        null
      : null,
  );
  const [expandedRow, setExpandedRow] = useState(null);
  const [scratchIndex, setScratchIndex] = useState(0);
  const [copyTableOk, setCopyTableOk] = useState(false);
  const [lookupAiText, setLookupAiText] = useState('');
  const [lookupAiLoading, setLookupAiLoading] = useState(false);
  const [lookupAiErr, setLookupAiErr] = useState('');
  const [favoriteMsg, setFavoriteMsg] = useState('');
  const [confirmedLookupSelection, setConfirmedLookupSelection] = useState(() =>
    initialLookup?.matchKey
      ? { query: initialLookup.query.trim(), key: initialLookup.matchKey }
      : null,
  );
  const lookupAbortRef = useRef(null);

  const words = useMemo(() => [...verbs, ...adjectives], [verbs, adjectives]);
  const wordByKey = useMemo(
    () => new Map(words.map((word) => [wordKeyLocal(word), word])),
    [words],
  );
  const reference = useMemo(() => normalizeReferenceState(state.reference), [state.reference]);
  const historyWords = reference.history.map(
    (historyWord) => wordByKey.get(wordKeyLocal(historyWord)) || historyWord,
  );
  const referenceSelectedWord = reference.selected
    ? wordByKey.get(wordKeyLocal(reference.selected)) || null
    : null;
  const matches = useMemo(() => searchWords(query, words), [query, words]);
  const lookupMatches = useMemo(
    () => formLookupCandidates(query, words, { history: reference.history }),
    [query, reference.history, words],
  );
  const ambiguousExactLookup = hasAmbiguousExactLookup(lookupMatches);
  const reverseLookupFocused =
    lookupMatches.length > 0 &&
    (ambiguousExactLookup || !isDictionaryLookupQuery(query, lookupMatches[0]?.word));
  const confirmedLookupMatchKey =
    confirmedLookupSelection?.query === query.trim() ? confirmedLookupSelection.key : '';
  const activeLookupMatch = useMemo(() => {
    if (!query.trim() || !reverseLookupFocused) return null;
    if (ambiguousExactLookup) {
      return (
        lookupMatches.find((match) => lookupMatchKey(match) === confirmedLookupMatchKey) || null
      );
    }
    return lookupMatches[0] || null;
  }, [ambiguousExactLookup, confirmedLookupMatchKey, lookupMatches, query, reverseLookupFocused]);
  const scratchCandidates = useMemo(() => adHocReferenceCandidates(query), [query]);
  const scratchCandidate =
    scratchCandidates[Math.min(scratchIndex, Math.max(0, scratchCandidates.length - 1))] || null;
  const scratchMatchesKnown = !!(
    scratchCandidate &&
    words.some(
      (w) =>
        w.group === scratchCandidate.group &&
        (w.dict === scratchCandidate.dict || w.reading === scratchCandidate.reading),
    )
  );
  const showScratch = !!(
    query.trim() &&
    scratchCandidate &&
    !scratchMatchesKnown &&
    !lookupMatches.length
  );
  const scratchRows = showScratch ? formRows(scratchCandidate) : [];
  const scratchMasuDiagnostic = showScratch ? ruMasuDiagnostic(scratchCandidate) : null;
  useEffect(() => {
    if (!query.trim()) return;
    if (!selected || !words.some((w) => w.dict === selected.dict)) {
      setSelected(matches[0] || referenceSelectedWord || null);
    }
  }, [matches, query, words, selected, referenceSelectedWord]);

  useEffect(() => {
    const trimmedQuery = query.trim();
    if (!trimmedQuery || !lookupMatches.length || ambiguousExactLookup) return;
    const topWord = lookupMatches[0]?.word || null;
    if (!topWord) return;
    setSelected((current) =>
      current && wordKeyLocal(current) === wordKeyLocal(topWord) ? current : topWord,
    );
  }, [ambiguousExactLookup, lookupMatches, query]);

  useEffect(() => {
    setLookupAiText('');
    setLookupAiErr('');
  }, [query]);

  useEffect(() => {
    setScratchIndex(0);
  }, [query]);

  const queryActive = !!query.trim();
  const selectedKey = selected ? wordKeyLocal(selected) : '';
  const selectedMatchesQuery =
    !queryActive ||
    matches.some((word) => wordKeyLocal(word) === selectedKey) ||
    lookupMatches.some((match) => wordKeyLocal(match.word) === selectedKey);
  const detailWord =
    queryActive && selectedMatchesQuery && !activeLookupMatch && !ambiguousExactLookup
      ? selected
      : null;
  const hasReferenceDetail = !!(showScratch || activeLookupMatch || detailWord);
  const primaryLookupMatches = lookupMatches.slice(0, 5);
  const additionalExactLookupMatches = ambiguousExactLookup ? lookupMatches.slice(5) : [];
  const primaryResultWordKeys = new Set(
    lookupMatches.map((match) => wordKeyLocal(match.word)).filter(Boolean),
  );
  if (activeLookupMatch?.word) primaryResultWordKeys.add(wordKeyLocal(activeLookupMatch.word));
  if (detailWord) primaryResultWordKeys.add(wordKeyLocal(detailWord));
  const otherWordMatches = matches.filter((word) => !primaryResultWordKeys.has(wordKeyLocal(word)));
  const rows = detailWord ? referenceRows(detailWord, state) : [];
  const selectedView = detailWord ? promptDisplay(detailWord, null, practicePrefs) : null;
  const selectedMasuDiagnostic = detailWord ? ruMasuDiagnostic(detailWord) : null;
  const activeLookupRows = activeLookupMatch ? referenceRows(activeLookupMatch.word, state) : [];
  const activeLookupView = activeLookupMatch
    ? lookupMatchDisplay(activeLookupMatch, practicePrefs)
    : null;
  const activeLookupWordView = activeLookupMatch
    ? promptDisplay(activeLookupMatch.word, null, practicePrefs)
    : null;
  const masteredRows = rows.filter((r) => r.progress.status === 'mastered').length;
  const favoritesList = findFavoritesList(wordLists);
  const selectedFavorited = favoriteListHasWord(wordLists, detailWord);
  const favoriteCount = (favoritesList?.wordKeys || []).length;
  const weakRuleCount = reference.weakRules.length;

  useEffect(() => {
    setCopyTableOk(false);
  }, [selected?.dict, selected?.group]);

  useEffect(() => {
    setExpandedRow(null);
  }, [selected?.dict, selected?.group]);

  useEffect(() => {
    setFavoriteMsg('');
  }, [selected?.dict, selected?.group]);

  function updateReference(fn) {
    setState((prev) => ({ ...prev, reference: fn(prev.reference) }));
  }

  function rememberSearch(q = query) {
    updateReference((ref) => referenceWithSearch(ref, q));
  }

  function changeQuery(nextQuery) {
    setQuery(nextQuery);
    setConfirmedLookupSelection(null);
  }

  function chooseReferenceWord(word, q = query) {
    if (!String(q || '').trim()) changeQuery(word.dict);
    setSelected(word);
    if (String(q || '').trim()) rememberSearch(q);
    updateReference((ref) => referenceWithSelected(referenceWithHistory(ref, word), word));
  }

  function confirmLookupMatch(match) {
    setConfirmedLookupSelection({ query: query.trim(), key: lookupMatchKey(match) });
    chooseReferenceWord(match.word);
  }

  function clearReferenceMemory() {
    updateReference(() => normalizeReferenceState());
  }

  function launchReferencePractice(word, type, options) {
    practiceWord(word, type, {
      ...options,
      source: 'reference',
      returnTo: 'reference',
      lookupReturn: {
        query,
        wordKey: word ? wordKeyLocal(word) : '',
        matchKey: lookupMatchKey(activeLookupMatch),
      },
    });
  }

  function isSelectedWord(word) {
    return !!(selected && word && selected.dict === word.dict && selected.group === word.group);
  }

  function toggleFavorite() {
    if (!selected || !setWordLists) return;
    const result = toggleFavoriteInLists(wordLists, selected);
    setWordLists(result.wordLists);
    setFavoriteMsg(
      result.favorited
        ? `Added to ${FAVORITES_LIST_NAME}.`
        : `Removed from ${FAVORITES_LIST_NAME}.`,
    );
  }

  function useFavoritesForDrill() {
    if (!setPracticePrefs) return;
    let list = findFavoritesList(wordLists);
    let nextLists = wordLists;
    if (!list && selected && setWordLists) {
      const result = toggleFavoriteInLists(wordLists, selected);
      nextLists = result.wordLists;
      list = findFavoritesList(nextLists);
      setWordLists(nextLists);
    }
    if (!list) return;
    const selectedIds = practicePrefs.wordListIds || [];
    setPracticePrefs({
      ...practicePrefs,
      wordListIds: selectedIds.includes(list.id) ? selectedIds : [...selectedIds, list.id],
    });
    setFavoriteMsg(`${list.name || FAVORITES_LIST_NAME} enabled for Practice.`);
  }

  function drillSelectedWord() {
    if (!selected) return;
    if (practiceWord) {
      setFavoriteMsg(`Drilling only ${selected.dict}.`);
      launchReferencePractice(selected, null, {
        launchMode: 'word',
        referenceLabel: 'Word focus',
      });
      return;
    }
    if (!setWordLists || !setPracticePrefs) return;
    const result = focusWordInLists(wordLists, selected);
    setWordLists(result.wordLists);
    setPracticePrefs(focusPracticePrefsForWord(practicePrefs, selected));
    setFavoriteMsg(`Drilling only ${selected.dict}.`);
    if (setTab) {
      setTab('practice');
    }
  }

  function drillSelectedWordSweep() {
    if (!detailWord || !practiceWord) return;
    setFavoriteMsg(`Practicing enabled form types for ${detailWord.dict}.`);
    launchReferencePractice(detailWord, null, {
      launchMode: 'word-sweep',
      referenceLabel: 'Enabled forms',
    });
  }

  function applyReferencePracticeTarget(target, sourceWord = selected) {
    if (!target || !setPracticePrefs) return;
    const typeIds = regularPracticeTypeIds(
      target.typeIds?.length ? target.typeIds : [target.typeId],
    );
    if (!typeIds.length) return;
    setPracticePrefs(referencePracticePrefsForTarget(practicePrefs, target));
    setState((prev) => {
      const remembered = sourceWord
        ? referenceWithSelected(referenceWithHistory(prev.reference, sourceWord), sourceWord)
        : normalizeReferenceState(prev.reference);
      const withReference = { ...prev, reference: remembered };
      return typeIds.length
        ? updateStatePracticeSelection(
            withReference,
            practiceSelectionForTypeIds(typeIds, prev.practiceSelection),
          )
        : withReference;
    });
  }

  function practiceReferenceForm(word, type) {
    if (!word || !type) return;
    if (!practiceCategoryForType(type.id) && practiceWord) {
      launchReferencePractice(word, type.id, { launchMode: 'drill' });
      return;
    }
    const target = referenceRuleTarget(word, type);
    applyReferencePracticeTarget(target, word);
    setFavoriteMsg(`Drilling ${target?.label || type.label}.`);
    if (practiceWord) {
      launchReferencePractice(word, type.id, {
        launchMode: 'drill',
        referenceLabel: target?.label || type.label,
      });
    } else if (setTab) {
      setTab('practice');
    }
  }

  function drillReferenceRow(row) {
    if (!selected || !row) return;
    practiceReferenceForm(selected, row.type);
  }

  function compareReferenceRow(row) {
    if (!selected || !row) return;
    if (!practiceCategoryForType(row.type.id)) {
      practiceReferenceForm(selected, row.type);
      return;
    }
    const target = compareReferenceRuleTarget(selected, row.type);
    applyReferencePracticeTarget(target);
    setFavoriteMsg(`Comparing ${target?.typeIds?.length || 1} nearby forms.`);
    if (practiceWord) {
      launchReferencePractice(selected, row.type.id, {
        launchMode: 'compare',
        referenceLabel: target?.label || row.type.label,
      });
    } else if (setTab) {
      setTab('practice');
    }
  }

  function addReferenceWeakRule(row) {
    if (!selected || !row) return;
    const target = referenceRuleTarget(selected, row.type);
    setState((prev) => ({
      ...prev,
      reference: referenceWithWeakRule(
        referenceWithSelected(referenceWithHistory(prev.reference, selected), selected),
        target,
      ),
    }));
    setFavoriteMsg(`${target?.label || row.type.label} added to weak forms.`);
  }

  function drillWeakReferenceRules() {
    const target = weakReferencePracticeTarget(reference);
    if (!target) return;
    const typeIds = regularPracticeTypeIds(target.typeIds);
    if (!typeIds.length && practiceWord) {
      launchReferencePractice(null, target.typeIds[0], { launchMode: 'weak' });
      return;
    }
    applyReferencePracticeTarget(target);
    setFavoriteMsg(`Drilling ${target.label}.`);
    const seedType = selected
      ? typeIds.find((id) =>
          isAdjective(selected) ? id.startsWith('adj-') : !id.startsWith('adj-'),
        )
      : null;
    if (practiceWord && selected && target.groups.includes(selected.group) && seedType) {
      launchReferencePractice(selected, seedType, {
        launchMode: 'weak',
        referenceLabel: target.label,
      });
    } else if (setTab) {
      setTab('practice');
    }
  }

  function renderReferenceRowActions(row, mobile = false) {
    const target = selected ? referenceRuleTarget(selected, row.type) : null;
    const added = referenceHasWeakRule(reference, target);
    const isRegularForm = !!practiceCategoryForType(row.type.id);
    const buttonBase = mobile
      ? 'flex-1 min-w-[7rem] px-3 py-2 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition'
      : 'h-8 w-8 rounded-lg border inline-flex items-center justify-center transition';
    const quiet =
      'border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800';
    return (
      <div className={`flex ${mobile ? 'flex-wrap' : 'flex-nowrap'} gap-1.5`}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            drillReferenceRow(row);
          }}
          className={`${buttonBase} bg-stone-800 hover:bg-stone-900 dark:bg-stone-200 dark:hover:bg-stone-100 text-white dark:text-stone-900 border-stone-800 dark:border-stone-200`}
          title={`${isRegularForm ? 'Drill' : 'Guide'} ${row.type.label}`}
          aria-label={`${isRegularForm ? 'Drill' : 'Guide'} ${row.type.label}`}
        >
          <IconRefresh className="w-3.5 h-3.5" />
          <span className={mobile ? '' : 'sr-only'}>{isRegularForm ? 'Drill' : 'Guide'}</span>
        </button>
        {isRegularForm && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              compareReferenceRow(row);
            }}
            className={`${buttonBase} ${quiet}`}
            title={`Compare ${row.type.label}`}
            aria-label={`Compare ${row.type.label}`}
          >
            <IconList className="w-3.5 h-3.5" />
            <span className={mobile ? '' : 'sr-only'}>Compare</span>
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            addReferenceWeakRule(row);
          }}
          className={`${buttonBase} ${
            added
              ? 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/30 dark:border-amber-800 dark:text-amber-300'
              : quiet
          }`}
          title={`Add ${row.type.label} to weak forms`}
          aria-label={`Add ${row.type.label} to weak forms`}
        >
          <IconFlame className="w-3.5 h-3.5" />
          <span className={mobile ? '' : 'sr-only'}>{added ? 'Added' : 'Weak'}</span>
        </button>
      </div>
    );
  }

  async function copyTable() {
    if (!selected || !rows.length) return;
    const header = ['Word', 'Reading', 'Meaning', 'Group', 'Form', 'Answer', 'Romaji', 'Rule'].join(
      '\t',
    );
    const body = rows.map((r) =>
      [
        selected.dict,
        selected.reading,
        selected.meaning,
        GROUP_NAMES[selected.group] || selected.group,
        r.type.label,
        r.answer,
        kanaToRomaji(r.answer),
        r.explanation.rule,
      ].join('\t'),
    );
    const text = [header, ...body].join('\n');
    try {
      let copied = false;
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      } else {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.left = '-9999px';
        document.body.appendChild(area);
        area.select();
        copied = document.execCommand('copy');
        document.body.removeChild(area);
      }
      if (copied) {
        setCopyTableOk(true);
        setTimeout(() => setCopyTableOk(false), 1800);
      }
    } catch {}
  }

  async function explainLookup() {
    if (!query.trim() || !geminiKey || !lookupMatches.length) return;
    if (lookupAiLoading) {
      lookupAbortRef.current?.abort();
      lookupAbortRef.current = null;
      setLookupAiLoading(false);
      return;
    }
    const controller = new AbortController();
    lookupAbortRef.current = controller;
    setLookupAiLoading(true);
    setLookupAiErr('');
    setLookupAiText('');
    try {
      const candidates = lookupMatches
        .slice(0, 6)
        .map(
          (m, i) =>
            `${i + 1}. ${m.surface} / ${m.answer} = ${m.word.dict} (${m.word.reading}), ${m.type.label}, ${GROUP_NAMES[m.word.group]}, ${m.word.meaning}, ${m.matchKind}`,
        )
        .join('\n');
      const prompt = `A Japanese learner searched this conjugated form or sentence fragment: "${query}".\n\nLocal reverse-conjugation candidates:\n${candidates}\n\nRank the likely intended candidate, explain the conjugation rule briefly, mention any ambiguity, and give one tiny practice prompt.`;
      const reply = await callGemini(
        [{ role: 'user', parts: [{ text: prompt }] }],
        geminiKey,
        900,
        0.25,
        aiSystemFromPrefs(practicePrefs, AI_COACH_SYSTEM),
      );
      if (!controller.signal.aborted) setLookupAiText(reply);
    } catch (e) {
      if (!controller.signal.aborted) setLookupAiErr(e.message || 'AI lookup failed.');
    }
    if (!controller.signal.aborted) setLookupAiLoading(false);
    lookupAbortRef.current = null;
  }

  function speakJapaneseLocal(text) {
    // Prefer a recorded clip with TTS fallback (improvement #18).
    playPronunciation(text, 0.9, practicePrefs.voiceURI);
  }

  function renderLookupChoice(match) {
    const active = lookupMatchKey(match) === lookupMatchKey(activeLookupMatch);
    const hasAnotherForm =
      ambiguousExactLookup &&
      lookupMatches.some(
        (other) =>
          wordKeyLocal(other.word) === wordKeyLocal(match.word) && other.type.id !== match.type.id,
      );
    const formMeaning = hasAnotherForm ? exerciseEnglishForForm(match.word, match.type.id) : '';
    const answerView =
      match.matchKind === 'variant'
        ? {
            main: match.surface || match.answer,
            sub: match.surface && match.surface !== match.answer ? match.answer : '',
            lang: 'ja',
          }
        : formDisplay(match.answer, practicePrefs, match.word, match.type.id);
    const wordView = promptDisplay(match.word, null, practicePrefs);

    return (
      <button
        key={`${wordKeyLocal(match.word)}-${match.type.id}-${match.matchKind}`}
        type="button"
        onClick={() => confirmLookupMatch(match)}
        aria-pressed={active}
        className={`w-full rounded-lg border px-3 py-2 text-left transition ${
          active
            ? 'border-indigo-200 bg-indigo-50 dark:border-indigo-800 dark:bg-indigo-950/30'
            : 'border-stone-100 hover:border-stone-200 hover:bg-stone-50 dark:border-stone-800 dark:hover:border-stone-700 dark:hover:bg-stone-800/40'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <ScriptDisplay
              view={answerView}
              className="text-sm font-medium text-stone-900 dark:text-stone-50"
              subClassName="text-[11px] text-stone-600 dark:text-stone-400"
            />
            <div className="mt-0.5 text-[11px] text-stone-600 dark:text-stone-400">
              {match.type.label}
            </div>
          </div>
          <span
            className={`shrink-0 rounded-full px-1.5 py-0.5 text-xs font-semibold ${
              match.matchKind === 'exact'
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
            }`}
          >
            {match.matchKind}
          </span>
        </div>
        {formMeaning && (
          <div className="mt-1 text-xs font-medium text-stone-800 dark:text-stone-200">
            {formMeaning}
          </div>
        )}
        <div className="mt-1 truncate text-xs text-stone-600 dark:text-stone-400">
          <span className="font-semibold text-stone-800 dark:text-stone-200" lang={wordView.lang}>
            {wordView.main}
          </span>
          {wordView.sub && (
            <span className="text-stone-600 dark:text-stone-400"> ({wordView.sub})</span>
          )}{' '}
          · {match.word.meaning}
        </div>
        {match.variantNote && (
          <div className="mt-1 text-[11px] leading-tight text-stone-600 dark:text-stone-400">
            {match.variantNote}
          </div>
        )}
      </button>
    );
  }

  return (
    <div
      className={`grid grid-cols-1 gap-4 text-left ${
        hasReferenceDetail ? 'lg:grid-cols-[360px_1fr]' : ''
      }`}
    >
      <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 overflow-hidden flex flex-col">
        <div className="p-3 border-b border-stone-100 dark:border-stone-800">
          <div className="relative">
            <IconSearch className="w-4 h-4 absolute left-3 top-2.5 text-stone-500 dark:text-stone-400 pointer-events-none" />
            <input
              value={query}
              onChange={(e) => changeQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && query.trim()) rememberSearch(query);
              }}
              placeholder="Search word or form"
              aria-label="Search for a word or conjugation form"
              className="w-full pl-9 pr-9 py-2 text-sm border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 rounded-lg focus:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/40 focus:outline-none transition"
              autoCorrect="off"
              spellCheck="false"
            />
            {query && (
              <button
                type="button"
                onClick={() => changeQuery('')}
                aria-label="Clear lookup search"
                title="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-md text-stone-500 hover:bg-stone-100 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100 transition"
              >
                <IconX className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {!query.trim() && (reference.recentSearches.length || historyWords.length) ? (
            <div className="mt-3 border-t border-stone-100 dark:border-stone-800 pt-3 space-y-3">
              {reference.recentSearches.length > 0 && (
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs uppercase tracking-wider text-stone-600 dark:text-stone-400">
                    <span>Recent searches</span>
                    <button
                      type="button"
                      onClick={clearReferenceMemory}
                      className="normal-case tracking-normal text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-200"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5 font-sans">
                    {reference.recentSearches.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => changeQuery(s)}
                        className="px-2 py-1 rounded-lg border border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800 text-xs text-stone-700 dark:text-stone-300 truncate max-w-full"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {historyWords.length > 0 && (
                <div>
                  <div className="text-xs uppercase tracking-wider text-stone-600 dark:text-stone-400 mb-2">
                    Lookup history
                  </div>
                  <div className="space-y-1.5">
                    {historyWords.slice(0, 6).map((w) => {
                      const wv = promptDisplay(w, null, practicePrefs);
                      return (
                        <button
                          key={w.dict + ':' + w.reading}
                          type="button"
                          onClick={() => chooseReferenceWord(w, '')}
                          className={`w-full text-left px-2 py-2 rounded-lg border transition ${
                            isSelectedWord(w)
                              ? 'border-indigo-200 bg-indigo-50 dark:border-indigo-800 dark:bg-indigo-950/30'
                              : 'border-stone-100 dark:border-stone-800 hover:border-stone-200 dark:hover:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <ScriptDisplay
                                view={wv}
                                className="text-sm font-medium truncate text-stone-900 dark:text-stone-100"
                                subClassName="text-[11px] text-stone-600 dark:text-stone-400 truncate"
                              />
                              <div className="text-xs text-stone-600 dark:text-stone-400 truncate">
                                {w.meaning}
                              </div>
                            </div>
                            <span className="text-xs tabular-nums px-1.5 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 flex-shrink-0">
                              x{w.count || 1}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : null}

          {query.trim() && (
            <div className="mt-3 border-t border-stone-100 dark:border-stone-800 pt-3">
              <div className="flex items-center justify-between gap-2 text-xs uppercase tracking-wider text-stone-600 dark:text-stone-400">
                <span>{ambiguousExactLookup ? 'Ambiguous exact match' : 'Reverse lookup'}</span>
                <span className="tabular-nums">
                  {lookupMatches.length
                    ? `${lookupMatches.length} hit${lookupMatches.length === 1 ? '' : 's'}`
                    : 'no exact hit'}
                </span>
              </div>
              {ambiguousExactLookup ? (
                <p className="mt-1 text-xs leading-relaxed text-stone-600 dark:text-stone-400">
                  Ranked by spelling, your lookup choices, and learner level. Choose the intended
                  word and form.
                </p>
              ) : null}
              {lookupMatches.length > 0 ? (
                <div
                  className={`mt-2 gap-1.5 ${
                    ambiguousExactLookup && !hasReferenceDetail
                      ? 'grid sm:grid-cols-2 lg:grid-cols-3'
                      : 'flex flex-col'
                  }`}
                >
                  {primaryLookupMatches.map(renderLookupChoice)}
                  {additionalExactLookupMatches.length > 0 && (
                    <details className="group mt-0 overflow-hidden rounded-lg border border-stone-200 dark:border-stone-800 sm:col-span-2 lg:col-span-3">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 bg-stone-50 px-3 py-2 text-xs font-semibold text-stone-700 dark:bg-stone-950/60 dark:text-stone-200 [&::-webkit-details-marker]:hidden">
                        <span>More exact interpretations</span>
                        <span className="inline-flex items-center gap-1.5 font-normal tabular-nums text-stone-600 dark:text-stone-400">
                          {additionalExactLookupMatches.length}
                          <IconChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
                        </span>
                      </summary>
                      <div className="space-y-1.5 border-t border-stone-200 p-2 dark:border-stone-800">
                        {additionalExactLookupMatches.map(renderLookupChoice)}
                      </div>
                    </details>
                  )}
                </div>
              ) : (
                <div className="mt-2 space-y-2 text-xs text-stone-600 dark:text-stone-400">
                  <p>No local form match yet. Try a dictionary form or romaji.</p>
                  {onOpenTool && (
                    <button
                      type="button"
                      onClick={() => onOpenTool('check', { query: query.trim() })}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/35 dark:text-indigo-300 dark:hover:bg-indigo-950/50 transition"
                    >
                      Try Check for typo diagnosis →
                    </button>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={explainLookup}
                disabled={!geminiKey || !lookupMatches.length}
                className="mt-2 w-full px-3 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-lg text-sm inline-flex items-center justify-center gap-1.5 transition"
              >
                <IconSpark className="w-4 h-4" />
                {lookupAiLoading ? 'Cancel' : 'AI disambiguate'}
              </button>
              {!geminiKey && (
                <div className="mt-1 text-[11px] text-stone-600 dark:text-stone-400 text-center">
                  Gemini is not configured for contextual ranking.
                </div>
              )}
              {lookupAiErr && (
                <div className="mt-2 text-xs text-rose-600 dark:text-rose-400">{lookupAiErr}</div>
              )}
              {lookupAiText && (
                <div className="mt-2 text-xs leading-relaxed whitespace-pre-wrap text-stone-700 dark:text-stone-300 max-h-72 overflow-y-auto">
                  {lookupAiText}
                </div>
              )}
              {showScratch && (
                <div className="mt-3 rounded-xl border border-indigo-100 dark:border-indigo-900 bg-indigo-50/60 dark:bg-indigo-950/20 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs uppercase tracking-wider text-indigo-700 dark:text-indigo-300 font-medium">
                      Scratch conjugator
                    </div>
                    <span className="text-xs rounded-full bg-white dark:bg-stone-800 px-2 py-0.5 text-indigo-700 dark:text-indigo-300">
                      {groupDisplayLabel(scratchCandidate.group)}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-stone-600 dark:text-stone-400">
                    Local table for{' '}
                    <span className="font-semibold text-stone-800 dark:text-stone-200" lang="ja">
                      {scratchCandidate.dict}
                    </span>
                    . {scratchCandidate.sourceNote}
                  </div>
                  {scratchMasuDiagnostic && (
                    <div className="mt-2 border-l-2 border-indigo-300 dark:border-indigo-700 pl-3 text-xs text-stone-600 dark:text-stone-300">
                      <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                        Masu check:{' '}
                      </span>
                      <span lang="ja" className="font-semibold text-stone-800 dark:text-stone-100">
                        {scratchMasuDiagnostic.dict}
                        {' → '}
                        {scratchMasuDiagnostic.politeSurface}
                      </span>
                      <span className="ml-1">{scratchMasuDiagnostic.contrast}</span>
                    </div>
                  )}
                  {scratchCandidates.length > 1 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {scratchCandidates.map((c, i) => (
                        <button
                          key={c.group}
                          type="button"
                          onClick={() => setScratchIndex(i)}
                          className={`px-2 py-1 rounded-lg border text-[11px] transition ${
                            scratchCandidate.group === c.group
                              ? 'bg-stone-800 text-white border-stone-800 dark:bg-indigo-600 dark:text-white dark:border-indigo-600'
                              : 'bg-white border-indigo-100 text-stone-600 dark:bg-stone-900 dark:border-stone-800 dark:text-stone-400'
                          }`}
                        >
                          {groupDisplayLabel(c.group)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        {!queryActive && (
          <div className="border-t border-stone-100 p-4 text-sm leading-relaxed text-stone-600 dark:border-stone-800 dark:text-stone-400 space-y-3">
            <p>
              Search a dictionary word or any conjugated form. Recent lookups stay above for quick
              access.
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-stone-600 dark:text-stone-400">Try:</span>
              {LOOKUP_EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  lang="ja"
                  onClick={() => changeQuery(example)}
                  className="rounded-full border border-stone-200 px-2.5 py-1 text-xs font-medium text-stone-700 hover:border-indigo-300 hover:bg-indigo-50 dark:border-stone-700 dark:text-stone-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/30 transition"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
        )}
        {queryActive && otherWordMatches.length > 0 && (
          <details className="group border-t border-stone-100 dark:border-stone-800">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-stone-700 hover:bg-stone-50 dark:text-stone-200 dark:hover:bg-stone-800/40 [&::-webkit-details-marker]:hidden">
              <span>Other words matching this search</span>
              <span className="inline-flex items-center gap-1.5 text-xs font-normal tabular-nums text-stone-600 dark:text-stone-400">
                {otherWordMatches.length}
                <IconChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
              </span>
            </summary>
            <div className="max-h-[560px] divide-y divide-stone-50 overflow-y-auto border-t border-stone-100 dark:divide-stone-800 dark:border-stone-800">
              {otherWordMatches.slice(0, 30).map((word) => {
                const wordView = promptDisplay(word, null, practicePrefs);
                return (
                  <button
                    key={`${word.group}:${word.dict}`}
                    type="button"
                    onClick={() => chooseReferenceWord(word, '')}
                    className={`w-full px-4 py-3 text-left transition ${
                      isSelectedWord(word)
                        ? 'bg-indigo-50 dark:bg-indigo-950/30'
                        : 'hover:bg-stone-50 dark:hover:bg-stone-800/40'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="font-medium text-stone-800 dark:text-stone-100">
                        <ScriptDisplay
                          view={wordView}
                          className=""
                          subClassName="text-xs text-stone-600 dark:text-stone-400"
                        />
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                        {favoriteListHasWord(wordLists, word) && (
                          <IconStar className="h-3 w-3 text-amber-500" />
                        )}
                        {isAdjective(word) ? 'adj' : 'verb'}
                      </span>
                    </div>
                    <div className="truncate text-xs text-stone-600 dark:text-stone-400">
                      {word.meaning}
                    </div>
                  </button>
                );
              })}
              {otherWordMatches.length > 30 && (
                <div className="px-4 py-2 text-xs text-stone-600 dark:text-stone-400">
                  Showing the first 30 matches. Refine the search to narrow the list.
                </div>
              )}
            </div>
          </details>
        )}
      </div>
      <div className="space-y-4">
        {showScratch && (
          <div className="bg-white dark:bg-stone-900 rounded-2xl border border-indigo-200 dark:border-indigo-900 overflow-hidden">
            <div className="p-4 border-b border-indigo-100 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/20">
              <div className="flex items-start justify-between gap-3 text-left">
                <div>
                  <div className="text-xs uppercase tracking-wider text-indigo-700 dark:text-indigo-400 font-semibold">
                    Scratch conjugator
                  </div>
                  <div
                    className="mt-1 text-3xl font-medium text-stone-900 dark:text-stone-50"
                    lang="ja"
                  >
                    {scratchCandidate.dict}
                  </div>
                  <div className="text-sm text-stone-600 dark:text-stone-400 mt-1">
                    {groupDisplayLabel(scratchCandidate.group)} · {scratchCandidate.sourceNote}
                  </div>
                </div>
              </div>
            </div>
            <div className="max-h-80 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 dark:bg-stone-950 text-stone-600 dark:text-stone-400 text-xs uppercase tracking-wider">
                  <tr>
                    <th scope="col" className="px-4 py-2 text-left font-medium">
                      Form
                    </th>
                    <th scope="col" className="px-4 py-2 text-left font-medium">
                      Answer
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-2 text-left font-medium hidden md:table-cell"
                    >
                      Rule
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {scratchRows.map((r) => {
                    const answer = surfaceFormForLocal(scratchCandidate, r.type.id) || r.answer;
                    const rv = formDisplay(answer, practicePrefs, scratchCandidate, r.type.id);
                    return (
                      <tr
                        key={r.type.id}
                        className="border-t border-stone-100 dark:border-stone-800"
                      >
                        <td className="px-4 py-2 text-left">
                          <div className="font-semibold text-stone-800 dark:text-stone-200">
                            {r.type.label}
                          </div>
                          <div className="text-xs text-stone-600 dark:text-stone-400">
                            {r.type.hint}
                          </div>
                        </td>
                        <td className="px-4 py-2 text-left">
                          <ScriptDisplay
                            view={rv}
                            word={scratchCandidate}
                            type={r.type.id}
                            colorHighlight={practicePrefs.colorCodeConjugations !== false}
                            className="text-lg text-stone-900 dark:text-stone-100"
                            subClassName="text-xs text-stone-600 dark:text-stone-400"
                          />
                        </td>
                        <td className="px-4 py-2 text-xs text-stone-600 dark:text-stone-400 hidden md:table-cell text-left">
                          {r.explanation.rule}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeLookupMatch && (
          <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 overflow-hidden">
            <div className="p-5 text-left">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="text-xs uppercase tracking-wider text-indigo-600 dark:text-indigo-300 font-semibold">
                    Focused lookup hit
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <ScriptDisplay
                      view={activeLookupView}
                      word={activeLookupMatch.word}
                      type={activeLookupMatch.type.id}
                      colorHighlight={practicePrefs.colorCodeConjugations !== false}
                      className="text-3xl font-semibold text-stone-950 dark:text-stone-50"
                      subClassName="text-sm text-stone-600 dark:text-stone-400 mt-1"
                    />
                    <span
                      className={`rounded-full px-2 py-1 text-xs font-semibold ${
                        activeLookupMatch.matchKind === 'exact'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                      }`}
                    >
                      {activeLookupMatch.matchKind}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="text-sm text-stone-600 dark:text-stone-400">
                      {activeLookupMatch.type.label} of
                    </span>
                    <ScriptDisplay
                      view={activeLookupWordView}
                      className="text-xl font-semibold text-stone-900 dark:text-stone-100"
                      subClassName="text-xs text-stone-600 dark:text-stone-400"
                    />
                    <span className="text-sm text-stone-600 dark:text-stone-400">
                      {activeLookupMatch.word.meaning}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-stone-600 dark:text-stone-400">
                    {groupDisplayLabel(activeLookupMatch.word.group)}
                    {groupAliasText(activeLookupMatch.word.group)
                      ? ` - ${groupAliasText(activeLookupMatch.word.group)}`
                      : ''}
                  </div>
                  <p className="mt-3 max-w-2xl text-sm leading-relaxed text-stone-600 dark:text-stone-300">
                    {activeLookupMatch.variantNote || activeLookupMatch.explanation.rule}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      practiceReferenceForm(activeLookupMatch.word, activeLookupMatch.type)
                    }
                    disabled={!practiceWord && !setTab}
                    className="px-3 py-2 bg-stone-800 hover:bg-stone-900 dark:bg-stone-200 dark:hover:bg-stone-100 disabled:opacity-40 text-white dark:text-stone-900 rounded-lg text-sm inline-flex items-center gap-1.5 transition"
                  >
                    <IconRefresh className="w-4 h-4" />
                    {practiceCategoryForType(activeLookupMatch.type.id)
                      ? 'Practice this form'
                      : 'Guide this form'}
                  </button>
                  <button
                    type="button"
                    onClick={() => speakJapaneseLocal(activeLookupMatch.answer)}
                    className="inline-flex min-h-10 min-w-10 items-center justify-center border border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800 rounded-lg text-stone-600 dark:text-stone-300"
                    title="Speak matched form"
                    aria-label="Speak matched form"
                  >
                    <IconVolume className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <details className="group mt-4 overflow-hidden rounded-xl border border-stone-200 dark:border-stone-800">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 bg-stone-50 px-3 py-2 text-sm font-medium text-stone-700 dark:bg-stone-950/60 dark:text-stone-200 [&::-webkit-details-marker]:hidden">
                  <span>Show full word reference</span>
                  <span className="inline-flex items-center gap-1.5 text-xs font-normal tabular-nums text-stone-600 dark:text-stone-400">
                    {activeLookupRows.length} forms
                    <IconChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
                  </span>
                </summary>
                <div className="max-h-96 overflow-y-auto border-t border-stone-200 dark:border-stone-800">
                  <table className="w-full text-sm">
                    <thead className="bg-stone-50 dark:bg-stone-950 text-stone-600 dark:text-stone-400 text-xs uppercase tracking-wider">
                      <tr>
                        <th scope="col" className="px-4 py-2 text-left font-medium">
                          Form
                        </th>
                        <th scope="col" className="px-4 py-2 text-left font-medium">
                          Answer
                        </th>
                        <th
                          scope="col"
                          className="px-4 py-2 text-left font-medium hidden md:table-cell"
                        >
                          Rule
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                      {activeLookupRows.map((r) => {
                        const rv = formDisplay(
                          r.answer,
                          practicePrefs,
                          activeLookupMatch.word,
                          r.type.id,
                        );
                        const current = r.type.id === activeLookupMatch.type.id;
                        return (
                          <tr
                            key={r.type.id}
                            className={
                              current
                                ? 'bg-indigo-50/60 dark:bg-indigo-950/20'
                                : 'bg-white dark:bg-stone-900'
                            }
                          >
                            <td className="px-4 py-2 text-left">
                              <div className="font-semibold text-stone-800 dark:text-stone-200">
                                {r.type.label}
                              </div>
                              <div className="text-xs text-stone-600 dark:text-stone-400">
                                {r.type.hint}
                              </div>
                            </td>
                            <td className="px-4 py-2 text-left">
                              <ScriptDisplay
                                view={rv}
                                word={activeLookupMatch.word}
                                type={r.type.id}
                                colorHighlight={practicePrefs.colorCodeConjugations !== false}
                                className="text-lg text-stone-900 dark:text-stone-100"
                                subClassName="text-xs text-stone-600 dark:text-stone-400"
                              />
                            </td>
                            <td className="px-4 py-2 text-xs text-stone-600 dark:text-stone-400 hidden md:table-cell text-left">
                              {r.explanation.rule}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </details>
            </div>
          </div>
        )}

        {detailWord && (
          <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5 text-left">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-stone-100 dark:border-stone-800 pb-4">
              <div className="min-w-0">
                <ScriptDisplay
                  view={selectedView}
                  className="text-4xl font-semibold text-stone-950 dark:text-stone-50"
                  subClassName="text-stone-600 dark:text-stone-400 mt-1"
                />
                <div className="text-sm text-stone-600 dark:text-stone-400 italic mt-2">
                  {detailWord.meaning}
                </div>
                <div className="text-xs text-stone-600 dark:text-stone-400 mt-1">
                  {groupDisplayLabel(detailWord.group)}
                </div>
                {groupAliasText(detailWord.group) && (
                  <div className="text-[11px] text-stone-600 dark:text-stone-400 mt-0.5">
                    {groupAliasText(detailWord.group)}
                  </div>
                )}
                {selectedMasuDiagnostic && (
                  <div className="mt-3 border-l-2 border-indigo-300 dark:border-indigo-700 pl-3 text-xs leading-relaxed text-stone-600 dark:text-stone-300">
                    <div className="font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">
                      Masu check
                    </div>
                    <div className="mt-0.5">
                      <span lang="ja" className="font-semibold text-stone-900 dark:text-stone-100">
                        {selectedMasuDiagnostic.dict}
                        {' → '}
                        {selectedMasuDiagnostic.politeSurface}
                      </span>
                      <span className="ml-2">{selectedMasuDiagnostic.clue}</span>
                    </div>
                    <div className="mt-0.5 text-stone-600 dark:text-stone-400">
                      {selectedMasuDiagnostic.contrast}
                    </div>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                <button
                  type="button"
                  onClick={drillSelectedWord}
                  disabled={!detailWord || (!practiceWord && (!setWordLists || !setPracticePrefs))}
                  className="px-3 py-2 bg-stone-800 hover:bg-stone-900 dark:bg-stone-200 dark:hover:bg-stone-100 disabled:opacity-40 text-white dark:text-stone-900 rounded-lg text-sm inline-flex items-center gap-1.5 transition"
                >
                  <IconRefresh className="w-4 h-4" />
                  Practice this
                </button>
                <button
                  type="button"
                  onClick={drillSelectedWordSweep}
                  disabled={!detailWord || !practiceWord}
                  className="px-3 py-2 border border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 disabled:opacity-40 dark:border-indigo-900/60 dark:bg-indigo-950/25 dark:text-indigo-300 dark:hover:bg-indigo-950/40 rounded-lg text-sm inline-flex items-center gap-1.5 transition"
                >
                  <IconList className="w-4 h-4" />
                  Practice enabled form types
                </button>
                <button
                  type="button"
                  onClick={toggleFavorite}
                  aria-pressed={selectedFavorited}
                  className={`px-3 py-2 border rounded-lg text-sm inline-flex items-center gap-1.5 transition ${
                    selectedFavorited
                      ? 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/30 dark:border-amber-800 dark:text-amber-300'
                      : 'border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300'
                  }`}
                >
                  <IconStar className="w-4 h-4" />
                  {selectedFavorited ? 'Favorited' : 'Favorite'}
                </button>
                <button
                  type="button"
                  onClick={useFavoritesForDrill}
                  disabled={!favoriteCount && !detailWord}
                  className="px-3 py-2 border border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800 disabled:opacity-40 rounded-lg text-stone-600 dark:text-stone-300 text-sm inline-flex items-center gap-1.5 transition"
                >
                  <IconList className="w-4 h-4" />
                  Practice favorites
                </button>
                <button
                  type="button"
                  onClick={drillWeakReferenceRules}
                  disabled={!weakRuleCount || !setPracticePrefs}
                  className="px-3 py-2 border border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800 disabled:opacity-40 rounded-lg text-stone-600 dark:text-stone-300 text-sm inline-flex items-center gap-1.5 transition"
                >
                  <IconFlame className="w-4 h-4" />
                  Practice weak forms
                </button>
                <button
                  type="button"
                  onClick={copyTable}
                  className="px-3 py-2 border border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800 rounded-lg text-stone-600 dark:text-stone-300 text-sm inline-flex items-center gap-1.5 transition"
                >
                  <IconList className="w-4 h-4" />
                  {copyTableOk ? 'Copied' : 'Copy table'}
                </button>
                <button
                  type="button"
                  onClick={() => speakJapaneseLocal(detailWord.reading)}
                  className="inline-flex min-h-10 min-w-10 items-center justify-center border border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800 rounded-lg text-stone-600 dark:text-stone-300"
                  title={`Speak ${detailWord.dict}`}
                  aria-label={`Speak ${detailWord.dict}`}
                >
                  <IconVolume className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-stone-600 dark:text-stone-400">
              <span
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 tabular-nums ${
                  selectedFavorited
                    ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/35 dark:text-amber-300'
                    : 'bg-stone-50 text-stone-700 dark:bg-stone-800 dark:text-stone-300'
                }`}
              >
                <IconStar className="w-3.5 h-3.5" />
                {favoriteCount} favorite{favoriteCount === 1 ? '' : 's'}
              </span>
              <span className="inline-flex items-center gap-1 rounded-lg px-2 py-1 tabular-nums bg-emerald-50 text-emerald-800 dark:bg-emerald-950/35 dark:text-emerald-300">
                <IconCheck className="w-3.5 h-3.5" />
                {masteredRows}/{rows.length} strong forms
              </span>
              {!!weakRuleCount && (
                <span className="inline-flex items-center gap-1 rounded-lg px-2 py-1 tabular-nums bg-amber-50 text-amber-800 dark:bg-amber-950/35 dark:text-amber-300">
                  <IconFlame className="w-3.5 h-3.5" />
                  {weakRuleCount} weak form{weakRuleCount === 1 ? '' : 's'}
                </span>
              )}
              {(favoriteMsg || copyTableOk) && (
                <span
                  role="status"
                  aria-live="polite"
                  className="inline-flex items-center gap-2 text-emerald-700 dark:text-emerald-400"
                >
                  <span>{copyTableOk ? 'Conjugation table copied.' : favoriteMsg}</span>
                  {favoriteMsg.includes('enabled for Practice') && setTab && (
                    <button
                      type="button"
                      onClick={() => setTab('practice')}
                      className="font-semibold underline hover:text-emerald-900 dark:hover:text-emerald-200"
                    >
                      Open Practice
                    </button>
                  )}
                </span>
              )}
            </div>
          </div>
        )}

        {detailWord && (
          <details className="group bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 overflow-hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-stone-700 dark:text-stone-200 [&::-webkit-details-marker]:hidden">
              <span>Show full conjugation table</span>
              <span className="inline-flex items-center gap-1.5 text-xs font-normal tabular-nums text-stone-600 dark:text-stone-400">
                {rows.length} forms
                <IconChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
              </span>
            </summary>
            <div className="overflow-x-auto border-t border-stone-200 dark:border-stone-800">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 dark:bg-stone-950 text-stone-600 dark:text-stone-400 text-xs uppercase tracking-wider">
                  <tr>
                    <th scope="col" className="px-4 py-2 text-left font-medium">
                      Form
                    </th>
                    <th scope="col" className="px-4 py-2 text-left font-medium">
                      Answer
                    </th>
                    <th scope="col" className="px-4 py-2 text-left font-medium">
                      Progress
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-2 text-left font-medium hidden md:table-cell"
                    >
                      Rule
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-2 text-left font-medium hidden sm:table-cell"
                    >
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {rows.map((r) => {
                    const rv = formDisplay(r.answer, practicePrefs, detailWord, r.type.id);
                    const expanded = expandedRow === r.type.id;
                    return (
                      <React.Fragment key={r.type.id}>
                        <tr
                          className={`border-t border-stone-100 dark:border-stone-800 transition ${expanded ? 'bg-indigo-50/20 dark:bg-indigo-950/15' : 'hover:bg-stone-50 dark:hover:bg-stone-800/40'}`}
                        >
                          <td className="px-4 py-2 text-left">
                            <button
                              type="button"
                              aria-expanded={expanded}
                              onClick={() => setExpandedRow(expanded ? null : r.type.id)}
                              className="group/row flex w-full items-start justify-between gap-2 text-left rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                            >
                              <span>
                                <span className="block font-semibold text-stone-800 dark:text-stone-200">
                                  {r.type.label}
                                </span>
                                <span className="block text-xs text-stone-600 dark:text-stone-400">
                                  {r.type.hint}
                                </span>
                              </span>
                              <IconChevronDown
                                className={`mt-0.5 h-4 w-4 shrink-0 text-stone-500 transition-transform dark:text-stone-400 ${expanded ? 'rotate-180' : ''}`}
                              />
                            </button>
                          </td>
                          <td className="px-4 py-2 text-left">
                            <div className="flex items-center gap-2">
                              <ScriptDisplay
                                view={rv}
                                word={detailWord}
                                type={r.type.id}
                                colorHighlight={practicePrefs.colorCodeConjugations !== false}
                                className="text-lg text-stone-900 dark:text-stone-100"
                                subClassName="text-xs text-stone-600 dark:text-stone-400"
                              />
                              <button
                                type="button"
                                onClick={() => speakJapaneseLocal(r.answer)}
                                className="inline-flex h-8 w-8 items-center justify-center border border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800 rounded-lg text-stone-600 dark:text-stone-300 flex-shrink-0"
                                title={`Speak ${r.type.label}`}
                                aria-label={`Speak ${r.type.label}`}
                              >
                                <IconVolume className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                          <td className="px-4 py-2 text-left">
                            <div
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-semibold ${r.progress.tone}`}
                            >
                              {r.progress.status === 'mastered' ? (
                                <IconCheck className="w-3.5 h-3.5" />
                              ) : (
                                <span
                                  className={`w-2 h-2 rounded-full ${r.progress.levelInfo.dot}`}
                                />
                              )}
                              <span>{r.progress.label}</span>
                            </div>
                            <div className="mt-1 text-[11px] tabular-nums text-stone-600 dark:text-stone-400 hidden sm:block">
                              {r.progress.detail}
                            </div>
                          </td>
                          <td className="px-4 py-2 text-xs text-stone-600 dark:text-stone-400 hidden md:table-cell text-left">
                            {r.explanation.rule}
                          </td>
                          <td className="px-4 py-2 hidden sm:table-cell">
                            {renderReferenceRowActions(r)}
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="bg-stone-50/50 dark:bg-stone-950/20">
                            <td
                              colSpan="5"
                              className="px-5 py-4 border-t border-stone-100 dark:border-stone-800 space-y-2.5"
                            >
                              <div className="sm:hidden">{renderReferenceRowActions(r, true)}</div>
                              <ConjugationBreakdown
                                word={detailWord}
                                type={r.type.id}
                                geminiKey={geminiKey}
                                practicePrefs={practicePrefs}
                                onOpenLearn={
                                  setTab
                                    ? () => {
                                        window.location.hash = 'formation-keys';
                                        setTab('learn');
                                      }
                                    : undefined
                                }
                                onOpenFormationKeys={
                                  setTab
                                    ? (visual) => {
                                        window.location.hash = buildFormationKeysHash(visual);
                                        setTab('learn');
                                      }
                                    : undefined
                                }
                              />
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
