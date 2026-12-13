import React, { useState, useEffect, useRef, useMemo } from 'react';
import { IconPlus, IconTrash } from '../components/Icons.jsx';
import { STARTER_VERBS, STARTER_ADJECTIVES } from '../data/starterWords.js';
import { getSuggestedWord, lookupWordWithGemini } from '../utils/gemini.js';
import { useTablist } from '../components/useTablist.js';
import { validateWord, sanitizeField, FIELD_LIMITS } from '../utils/validateWord.js';
import { wordKey } from '../utils/conjugator.js';
import { createDictionaryWordMatcher, normalizeWordSearchQuery } from '../utils/wordSearch.js';
import { useVirtualRows } from '../hooks/useVirtualRows.js';
import {
  VERB_GROUP_IDS,
  groupAliasText,
  groupDisplayLabel,
  groupSentenceLabel,
} from '../utils/groupDisplay.js';

// Windowing tuning for the dictionary table.
const ROW_HEIGHT = 53; // approximate rendered row height in px
const LIST_VIEWPORT = 600; // fixed scroll-container height when windowing
const VIRTUAL_THRESHOLD = 60; // only window once the list exceeds this many rows
const AI_HELP_UNAVAILABLE_MESSAGE = 'AI help is unavailable right now. Try again later.';
const SUGGESTION_UNAVAILABLE_MESSAGE = 'Suggestions are unavailable right now. Try again later.';
const ADJECTIVE_GROUP_IDS = ['i-adjective', 'na-adjective'];

function groupMatchesDictionary(group, isAdj) {
  return (isAdj ? ADJECTIVE_GROUP_IDS : VERB_GROUP_IDS).includes(group);
}

function isTransportOrProxyError(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('load failed') ||
    msg.includes('network') ||
    msg.includes('cors') ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('connection') ||
    msg.includes('unreachable') ||
    msg.includes('proxy') ||
    msg.includes('not configured')
  );
}

function calmAIError(error, fallback) {
  if (isTransportOrProxyError(error)) return fallback;
  const message = String(error?.message || error || '').trim();
  return message || fallback;
}

export default function CustomDictionaryViewSub({
  customVerbs,
  setCustomVerbs,
  customAdjectives,
  setCustomAdjectives,
  geminiKey,
  aiToolsEnabled = true,
  state,
}) {
  const [dictTab, setDictTab] = useState('verbs');
  // Switch tab + clear any half-filled add form. Used by both click and the
  // tablist's keyboard activation so the two paths behave identically.
  const selectDictTab = (id) => {
    setDictTab(id);
    setShowBuiltIns(false);
    setTableFilter('');
    setConfirmDelete(null);
    resetAdd(id);
  };
  const { tabProps, panelProps } = useTablist(['verbs', 'adjectives'], dictTab, selectDictTab);
  const [showAdd, setShowAdd] = useState(false);
  const [entryMode, setEntryMode] = useState('ai');
  const [showBuiltIns, setShowBuiltIns] = useState(false);
  const [tableFilter, setTableFilter] = useState('');
  const [query, setQuery] = useState('');
  const [addPhase, setAddPhase] = useState('idle');
  const [suggestion, setSuggestion] = useState(null);
  const [addError, setAddError] = useState('');
  const [mf, setMf] = useState({ dict: '', reading: '', meaning: '', group: 'ichidan' });
  const [mErr, setMErr] = useState('');
  const [sugg, setSugg] = useState(null);
  const [suggLoading, setSuggLoading] = useState(false);
  const [suggErr, setSuggErr] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(null);
  const suggGen = useRef(0);
  const lookupRequestRef = useRef(null);

  const isAdj = dictTab === 'adjectives';
  const geminiAvailable = aiToolsEnabled && !!geminiKey;
  const starterWords = isAdj ? STARTER_ADJECTIVES : STARTER_VERBS;
  const customWords = isAdj ? customAdjectives : customVerbs;
  const setCustomWords = isAdj ? setCustomAdjectives : setCustomVerbs;
  const corpusWords = useMemo(() => [...starterWords, ...customWords], [customWords, starterWords]);
  const customWordKeys = useMemo(() => new Set(customWords.map((w) => wordKey(w))), [customWords]);
  const baseDisplayedWords = showBuiltIns ? corpusWords : customWords;
  const normalizedFilter = normalizeWordSearchQuery(tableFilter);
  const displayedWords = useMemo(
    () =>
      normalizedFilter
        ? baseDisplayedWords.filter(createDictionaryWordMatcher(normalizedFilter))
        : baseDisplayedWords,
    [baseDisplayedWords, normalizedFilter],
  );

  // Window the table once the list gets long so a large dictionary stays smooth
  // (improvement #12). Below the threshold we render everything (no windowing).
  const virtualize = displayedWords.length > VIRTUAL_THRESHOLD;
  const { start, end, padTop, padBottom, onScroll } = useVirtualRows({
    count: displayedWords.length,
    rowHeight: ROW_HEIGHT,
    viewportHeight: LIST_VIEWPORT,
    enabled: virtualize,
  });
  const visibleWords = virtualize ? displayedWords.slice(start, end) : displayedWords;

  async function fetchSugg(wordsList) {
    if (!geminiAvailable) return;
    const gen = ++suggGen.current;
    const wlist = wordsList || corpusWords;
    setSuggLoading(true);
    setSuggErr('');
    setSugg(null);
    try {
      const r = await getSuggestedWord(wlist, geminiKey, isAdj);
      if (gen !== suggGen.current) return;
      if (!groupMatchesDictionary(r.group, isAdj)) {
        setSuggErr(SUGGESTION_UNAVAILABLE_MESSAGE);
        return;
      }
      if (wlist.some((v) => wordKey(v) === wordKey(r))) {
        setSuggErr('Suggestion was already in your list — try again');
        return;
      }
      setSugg(r);
    } catch (e) {
      if (gen === suggGen.current) setSuggErr(calmAIError(e, SUGGESTION_UNAVAILABLE_MESSAGE));
    } finally {
      if (gen === suggGen.current) setSuggLoading(false);
    }
  }

  useEffect(() => {
    suggGen.current += 1;
    setSugg(null);
    setSuggErr('');
    setSuggLoading(false);
  }, [geminiAvailable, dictTab]);

  useEffect(() => () => lookupRequestRef.current?.abort(), []);

  function resetAdd(nextTab = dictTab) {
    lookupRequestRef.current?.abort();
    setShowAdd(false);
    setEntryMode('ai');
    setQuery('');
    setAddPhase('idle');
    setSuggestion(null);
    setAddError('');
    setMf({
      dict: '',
      reading: '',
      meaning: '',
      group: nextTab === 'adjectives' ? 'i-adjective' : 'ichidan',
    });
    setMErr('');
  }

  async function lookup() {
    if (!query.trim()) return;
    if (addPhase === 'loading') {
      lookupRequestRef.current?.abort();
      setAddPhase('idle');
      return;
    }
    lookupRequestRef.current?.abort();
    const request = new AbortController();
    lookupRequestRef.current = request;
    setAddPhase('loading');
    setAddError('');
    try {
      const r = await lookupWordWithGemini(query, geminiKey, isAdj, { signal: request.signal });
      if (request.signal.aborted) return;
      setSuggestion(r);
      setAddPhase('confirming');
    } catch (e) {
      if (!request.signal.aborted) {
        setAddPhase('error');
        setAddError(calmAIError(e, AI_HELP_UNAVAILABLE_MESSAGE));
      }
    } finally {
      if (lookupRequestRef.current === request) lookupRequestRef.current = null;
    }
  }

  function doAdd(rawWord) {
    // Sanitize fields even for AI-sourced words before they hit storage/prompts.
    const word = {
      ...rawWord,
      dict: sanitizeField(rawWord.dict, FIELD_LIMITS.dict),
      reading: sanitizeField(rawWord.reading, FIELD_LIMITS.reading),
      meaning: sanitizeField(rawWord.meaning, FIELD_LIMITS.meaning),
    };
    if (!groupMatchesDictionary(word.group, isAdj)) {
      const msg = isAdj ? 'Choose a Japanese adjective to add.' : 'Choose a Japanese verb to add.';
      setAddError(msg);
      setMErr(msg);
      setAddPhase('error');
      return;
    }
    if (corpusWords.some((v) => wordKey(v) === wordKey(word))) {
      const msg = `${word.dict} is already in your list`;
      setAddError(msg);
      setMErr(msg);
      setAddPhase('error');
      return;
    }
    const newCustom = [...customWords, word];
    setCustomWords(newCustom);
    suggGen.current += 1;
    setSugg(null);
    setSuggErr('');
    setSuggLoading(false);
    resetAdd();
  }

  function addManual() {
    setMErr('');
    // Sanitize and validate before storing — fields end up in localStorage,
    // cloud sync, and AI prompts (improvement #16).
    const { ok, errors, word } = validateWord(mf);
    if (!ok) {
      setMErr(errors[0]);
      return;
    }
    doAdd(word);
  }

  const groupLabelFor = (group) => groupDisplayLabel(group);
  const groupLongFor = (group) => groupSentenceLabel(group);
  const manualGroupOptions = isAdj
    ? [
        { id: 'i-adjective', label: groupDisplayLabel('i-adjective') },
        { id: 'na-adjective', label: groupDisplayLabel('na-adjective') },
      ]
    : VERB_GROUP_IDS.map((id) => ({
        id,
        label: groupDisplayLabel(id),
        aliasText: groupAliasText(id),
      }));

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="Custom dictionary type"
        className="flex gap-2 p-1 bg-stone-100 dark:bg-stone-950 rounded-xl border border-stone-200 dark:border-stone-800"
      >
        <button
          type="button"
          {...tabProps('verbs')}
          onClick={() => selectDictTab('verbs')}
          className={`flex-1 py-1.5 rounded-lg text-xs font-medium ${
            dictTab === 'verbs'
              ? 'bg-white dark:bg-stone-600 text-stone-800 dark:text-white shadow-sm'
              : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-200'
          }`}
        >
          Verbs
        </button>
        <button
          type="button"
          {...tabProps('adjectives')}
          onClick={() => selectDictTab('adjectives')}
          className={`flex-1 py-1.5 rounded-lg text-xs font-medium ${
            dictTab === 'adjectives'
              ? 'bg-white dark:bg-stone-600 text-stone-800 dark:text-white shadow-sm'
              : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-200'
          }`}
        >
          Adjectives
        </button>
      </div>

      <div {...panelProps(dictTab)} className="space-y-4">
        <div className="flex justify-between items-center">
          <div className="text-sm text-stone-600 dark:text-stone-400">
            {customWords.length} custom {isAdj ? 'adjective' : 'verb'}
            {customWords.length === 1 ? '' : 's'}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowBuiltIns((current) => !current)}
              aria-pressed={showBuiltIns}
              className="rounded-lg border border-stone-200 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-50 dark:border-stone-800 dark:text-stone-200 dark:hover:bg-stone-800"
            >
              {showBuiltIns ? 'Hide built-ins' : `Show ${starterWords.length} built-ins`}
            </button>
            <button
              type="button"
              onClick={() => {
                if (showAdd) resetAdd();
                else setShowAdd(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm transition"
            >
              <IconPlus className="w-4 h-4" />
              Add {isAdj ? 'adjective' : 'verb'}
            </button>
          </div>
        </div>

        {geminiAvailable && (
          <div className="bg-indigo-50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900 rounded-2xl p-4">
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs uppercase tracking-wider text-indigo-700 dark:text-indigo-300 font-medium">
                💡 Suggested next {isAdj ? 'adjective' : 'verb'}
              </div>
              <button
                type="button"
                onClick={() => fetchSugg()}
                disabled={suggLoading}
                className="text-xs font-medium text-indigo-700 hover:text-indigo-900 dark:text-indigo-300 dark:hover:text-indigo-100 disabled:opacity-50 transition"
              >
                {suggLoading ? '...' : sugg || suggErr ? 'Suggest another' : 'Suggest word'}
              </button>
            </div>
            <div role="status" aria-live="polite">
              {suggLoading && !sugg && (
                <div className="text-sm text-indigo-700 dark:text-indigo-300 italic">
                  Finding a good next {isAdj ? 'adjective' : 'verb'} for you…
                </div>
              )}
              {suggErr && <div className="text-sm text-rose-600 dark:text-rose-400">{suggErr}</div>}
            </div>
            {sugg && !suggLoading && (
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span
                      className="text-2xl font-medium text-stone-800 dark:text-stone-100"
                      lang="ja"
                    >
                      {sugg.dict}
                    </span>
                    {sugg.dict !== sugg.reading && (
                      <span className="text-sm text-indigo-700 dark:text-indigo-300" lang="ja">
                        {sugg.reading}
                      </span>
                    )}
                  </div>
                  <div className="text-sm text-stone-600 dark:text-stone-400 italic">
                    {sugg.meaning}
                  </div>
                  <div className="text-xs text-stone-600 dark:text-stone-400 mt-1 leading-relaxed">
                    {sugg.reason}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => doAdd(sugg)}
                  className="flex-shrink-0 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium"
                >
                  Add
                </button>
              </div>
            )}
          </div>
        )}

        {showAdd && (
          <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-medium text-stone-800 dark:text-stone-200">
                Add {isAdj ? 'an adjective' : 'a verb'}
              </h3>
              {geminiAvailable && (
                <div
                  role="group"
                  aria-label="Word entry mode"
                  className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-0.5 text-xs dark:border-stone-800 dark:bg-stone-950"
                >
                  <button
                    type="button"
                    aria-pressed={entryMode === 'ai'}
                    onClick={() => {
                      setEntryMode('ai');
                      setMErr('');
                    }}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      entryMode === 'ai'
                        ? 'bg-stone-800 text-white dark:bg-indigo-600'
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-300 dark:hover:text-white'
                    }`}
                  >
                    AI lookup
                  </button>
                  <button
                    type="button"
                    aria-pressed={entryMode === 'manual'}
                    onClick={() => {
                      lookupRequestRef.current?.abort();
                      setEntryMode('manual');
                      setAddError('');
                      setAddPhase('idle');
                    }}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      entryMode === 'manual'
                        ? 'bg-stone-800 text-white dark:bg-indigo-600'
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-300 dark:hover:text-white'
                    }`}
                  >
                    Manual entry
                  </button>
                </div>
              )}
            </div>
            {geminiAvailable && entryMode === 'ai' ? (
              addPhase !== 'confirming' ? (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        if (addPhase === 'error') {
                          setAddPhase('idle');
                          setAddError('');
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') lookup();
                      }}
                      placeholder={
                        isAdj
                          ? '美味しい, oishii, delicious, cold...'
                          : '食べる, taberu, to eat, swim…'
                      }
                      aria-label={isAdj ? 'Look up an adjective to add' : 'Look up a verb to add'}
                      disabled={addPhase === 'loading'}
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck="false"
                      className="flex-1 px-3 py-2 border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-200 rounded-lg focus:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/40 focus:outline-none disabled:opacity-50"
                    />
                    <button
                      type="button"
                      onClick={lookup}
                      disabled={!query.trim() && addPhase !== 'loading'}
                      className={`px-4 py-2 disabled:opacity-40 text-white rounded-lg text-sm font-medium min-w-16 ${addPhase === 'loading' ? 'bg-stone-600 hover:bg-stone-700' : 'bg-indigo-600 hover:bg-indigo-700'}`}
                    >
                      {addPhase === 'loading' ? 'Cancel' : 'Look up'}
                    </button>
                  </div>
                  <div role="status" aria-live="polite">
                    {addError && (
                      <div className="text-sm text-rose-600 dark:text-rose-400">{addError}</div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm text-stone-600 dark:text-stone-400">
                    Is this the right {isAdj ? 'adjective' : 'verb'}?
                  </p>
                  <div className="bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800 rounded-xl p-4">
                    <div
                      className="text-3xl font-medium mb-1 text-stone-800 dark:text-stone-100"
                      lang="ja"
                    >
                      {suggestion.dict}
                    </div>
                    {suggestion.dict !== suggestion.reading && (
                      <div className="text-base text-stone-600 dark:text-stone-400 mb-1" lang="ja">
                        {suggestion.reading}
                      </div>
                    )}
                    <div className="text-sm text-stone-600 dark:text-stone-400 italic">
                      {suggestion.meaning}
                    </div>
                    <div className="text-xs text-stone-600 dark:text-stone-400 mt-1">
                      {groupLongFor(suggestion.group)}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => doAdd(suggestion)}
                      className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium"
                    >
                      Add {isAdj ? 'adjective' : 'verb'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddPhase('idle');
                        setSuggestion(null);
                        setQuery('');
                      }}
                      className="px-3 py-2 border border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 rounded-lg text-sm"
                    >
                      Try again
                    </button>
                  </div>
                </div>
              )
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="custom-word-dictionary"
                      className="text-xs text-stone-600 dark:text-stone-400 block mb-1"
                    >
                      Dictionary form
                    </label>
                    <input
                      id="custom-word-dictionary"
                      type="text"
                      value={mf.dict}
                      onChange={(e) => setMf({ ...mf, dict: e.target.value })}
                      placeholder={isAdj ? '美味しい' : '食べる'}
                      lang="ja"
                      className="w-full px-3 py-2 border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-200 rounded-lg focus:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/40 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="custom-word-reading"
                      className="text-xs text-stone-600 dark:text-stone-400 block mb-1"
                    >
                      Reading (kana/romaji)
                    </label>
                    <input
                      id="custom-word-reading"
                      type="text"
                      value={mf.reading}
                      onChange={(e) => setMf({ ...mf, reading: e.target.value })}
                      placeholder={isAdj ? 'oishii' : 'taberu'}
                      lang="ja"
                      className="w-full px-3 py-2 border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-200 rounded-lg focus:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/40 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="custom-word-meaning"
                    className="text-xs text-stone-600 dark:text-stone-400 block mb-1"
                  >
                    Meaning
                  </label>
                  <input
                    id="custom-word-meaning"
                    type="text"
                    value={mf.meaning}
                    onChange={(e) => setMf({ ...mf, meaning: e.target.value })}
                    placeholder={isAdj ? 'delicious' : 'to eat'}
                    className="w-full px-3 py-2 border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-200 rounded-lg focus:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/40 focus:outline-none"
                  />
                </div>
                <fieldset>
                  <legend className="text-xs text-stone-600 dark:text-stone-400 block mb-1">
                    Group
                  </legend>
                  <div className="grid gap-2 grid-cols-2">
                    {manualGroupOptions.map((g) => (
                      <button
                        type="button"
                        key={g.id}
                        onClick={() => setMf({ ...mf, group: g.id })}
                        aria-pressed={mf.group === g.id}
                        className={`px-3 py-2 rounded-lg text-sm border transition ${
                          mf.group === g.id
                            ? 'bg-stone-800 text-white border-stone-800 dark:bg-indigo-600 dark:border-indigo-600'
                            : 'bg-white dark:bg-stone-950 border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300 hover:border-stone-300'
                        }`}
                      >
                        <span className="block leading-tight">{g.label}</span>
                        {g.aliasText && (
                          <span className="mt-0.5 block text-[11px] leading-tight opacity-80">
                            {g.aliasText}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <div role="status" aria-live="polite">
                  {mErr && <div className="text-sm text-rose-600 dark:text-rose-400">{mErr}</div>}
                </div>
                <button
                  type="button"
                  onClick={addManual}
                  className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-medium text-sm"
                >
                  Add
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => resetAdd()}
              className="mt-3 text-xs text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-200 block"
            >
              Cancel
            </button>
          </div>
        )}

        {(showBuiltIns || customWords.length > 8) && (
          <div>
            <label htmlFor="custom-dictionary-filter" className="sr-only">
              Filter {isAdj ? 'adjectives' : 'verbs'}
            </label>
            <input
              id="custom-dictionary-filter"
              type="search"
              value={tableFilter}
              onChange={(e) => setTableFilter(e.target.value)}
              placeholder={`Filter ${isAdj ? 'adjectives' : 'verbs'} by kanji, kana, romaji, or meaning…`}
              className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-900 focus:border-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-100"
            />
          </div>
        )}

        <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 overflow-hidden">
          <div
            className="overflow-x-auto overflow-y-auto"
            style={virtualize ? { maxHeight: LIST_VIEWPORT } : undefined}
            onScroll={virtualize ? onScroll : undefined}
          >
            <table className="w-full text-sm">
              <thead className="bg-stone-50 dark:bg-stone-950 text-stone-600 dark:text-stone-400 text-xs uppercase tracking-wider">
                <tr>
                  <th scope="col" className="px-4 py-2 text-left font-medium">
                    {isAdj ? 'Adjective' : 'Verb'}
                  </th>
                  <th scope="col" className="px-4 py-2 text-left font-medium">
                    Reading
                  </th>
                  <th scope="col" className="px-4 py-2 text-left font-medium hidden sm:table-cell">
                    Meaning
                  </th>
                  <th scope="col" className="px-4 py-2 text-left font-medium">
                    Group
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {displayedWords.length === 0 && (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-10 text-center text-sm text-stone-600 dark:text-stone-400"
                    >
                      {normalizedFilter
                        ? `No ${isAdj ? 'adjectives' : 'verbs'} match “${tableFilter.trim()}”.`
                        : `No custom ${isAdj ? 'adjectives' : 'verbs'} yet. Add one or show the built-ins.`}
                    </td>
                  </tr>
                )}
                {virtualize && padTop > 0 && (
                  <tr aria-hidden="true" style={{ height: padTop }}>
                    <td colSpan={5} className="p-0" />
                  </tr>
                )}
                {visibleWords.map((v) => {
                  const key = wordKey(v);
                  const vvs = state?.verbStats?.[v.dict] || {};
                  const totalSeen = Object.values(vvs).reduce((s, x) => s + x.seen, 0);
                  const totalIncorrect = Object.values(vvs).reduce((s, x) => s + x.incorrect, 0);
                  const acc =
                    totalSeen > 0
                      ? Math.round(((totalSeen - totalIncorrect) / totalSeen) * 100)
                      : null;
                  const isCustom = customWordKeys.has(key);
                  return (
                    <tr
                      key={key}
                      className="border-t border-stone-100 dark:border-stone-800 hover:bg-stone-50/50 dark:hover:bg-stone-800/50"
                    >
                      <td className="px-4 py-2 font-medium text-stone-900 dark:text-stone-100">
                        <div lang="ja">{v.dict}</div>
                        <div className="mt-0.5 text-xs font-normal text-stone-600 dark:text-stone-400 sm:hidden">
                          {v.meaning}
                        </div>
                      </td>
                      <td className="px-4 py-2 text-stone-600 dark:text-stone-300" lang="ja">
                        {v.reading}
                      </td>
                      <td className="px-4 py-2 text-stone-600 dark:text-stone-400 hidden sm:table-cell">
                        {v.meaning}
                      </td>
                      <td className="px-4 py-2 text-xs">
                        <div className="text-stone-600 dark:text-stone-400">
                          {groupLabelFor(v.group)}
                        </div>
                        {acc !== null && (
                          <div
                            className={`mt-0.5 tabular-nums ${acc >= 80 ? 'text-emerald-700 dark:text-emerald-400' : acc >= 50 ? 'text-amber-700 dark:text-amber-400' : 'text-rose-700 dark:text-rose-400'}`}
                          >
                            {totalSeen} seen · {acc}%
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2 text-right">
                        {isCustom &&
                          (confirmDelete === key ? (
                            <span className="flex items-center gap-1 justify-end">
                              <button
                                type="button"
                                onClick={() => {
                                  setCustomWords(customWords.filter((c) => wordKey(c) !== key));
                                  setConfirmDelete(null);
                                }}
                                className="min-h-8 text-xs px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded transition"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDelete(null)}
                                className="min-h-8 text-xs px-2 py-1 text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-200 transition"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(key)}
                              aria-label={`Delete ${v.dict}`}
                              title={`Delete ${v.dict}`}
                              className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-stone-500 hover:bg-rose-50 hover:text-rose-600 dark:text-stone-400 dark:hover:bg-rose-950/30 dark:hover:text-rose-400 transition"
                            >
                              <IconTrash className="w-4 h-4" />
                            </button>
                          ))}
                      </td>
                    </tr>
                  );
                })}
                {virtualize && padBottom > 0 && (
                  <tr aria-hidden="true" style={{ height: padBottom }}>
                    <td colSpan={5} className="p-0" />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
