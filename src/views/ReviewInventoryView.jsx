import React, { useId, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/AppStateContext.jsx';
import { compatibleTypes, getWordMeta, wordKey } from '../utils/conjugator.js';
import { createDictionaryWordMatcher, normalizeWordSearchQuery } from '../utils/wordSearch.js';
import {
  excludeWordFromReviewState,
  includeWordInReviewState,
  isWordExcludedFromReview,
} from '../utils/reviewScope.js';

function lessonLabel(word) {
  const meta = getWordMeta(word);
  const labels = [
    meta.lesson ? `Genki ${meta.lesson}` : '',
    meta.minnaLesson ? `Minna ${meta.minnaLesson}` : '',
    meta.jlpt || '',
  ].filter(Boolean);
  return labels.join(' / ') || 'Custom';
}

function wordRank(word) {
  const meta = getWordMeta(word);
  const genki = Number(meta.lesson || 999);
  const minna = Number(meta.minnaLesson || 999);
  const jlptRank = { N5: 0, N4: 1, N3: 2, N2: 3, N1: 4 }[meta.jlpt] ?? 9;
  return Math.min(genki, minna) * 100 + jlptRank * 10 + wordKey(word).length;
}

const INVENTORY_CAP = 120;

export default function ReviewInventoryView({ onOpenTool } = {}) {
  const { state, setState, allWords, practiceWord } = useApp();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [visibleLimit, setVisibleLimit] = useState(30);
  const [actionMessage, setActionMessage] = useState('');
  const searchId = useId();
  const searchInputRef = useRef(null);
  const q = normalizeWordSearchQuery(query);
  const allMatches = useMemo(() => {
    const matcher = createDictionaryWordMatcher(q);
    return [...(allWords || [])]
      .sort((a, b) => wordRank(a) - wordRank(b) || wordKey(a).localeCompare(wordKey(b)))
      .filter((word) => {
        if (!matcher(word)) return false;
        const excluded = isWordExcludedFromReview(state, word);
        if (statusFilter === 'included') return !excluded;
        if (statusFilter === 'excluded') return excluded;
        return true;
      });
  }, [allWords, q, state, statusFilter]);
  const sortedWords = useMemo(() => allMatches.slice(0, INVENTORY_CAP), [allMatches]);

  function clearSearch() {
    setQuery('');
    setVisibleLimit(30);
    setActionMessage('');
    searchInputRef.current?.focus();
  }

  function toggleWord(word) {
    const currentlyExcluded = isWordExcludedFromReview(state, word);
    setState((prev) =>
      isWordExcludedFromReview(prev, word)
        ? includeWordInReviewState(prev, word)
        : excludeWordFromReviewState(prev, word),
    );
    setActionMessage(
      currentlyExcluded
        ? `Restored ${word.dict} to automatic Practice.`
        : `Removed ${word.dict} from automatic Practice.`,
    );
  }

  function practiceInventoryWord(word) {
    const type = compatibleTypes(word).find(
      (item) =>
        (!state.enabledTypes || state.enabledTypes.includes(item.id)) &&
        !['plain-present', 'adj-plain-present'].includes(item.id),
    )?.id;
    practiceWord(word, type, { source: 'tools', launchMode: 'inventory' });
  }

  const totalWords = (allWords || []).length;
  const excludedWords = state.reviewScope?.excludedWordKeys?.length || 0;
  const shownCount = Math.min(visibleLimit, sortedWords.length);

  if (totalWords === 0) {
    return (
      <section className="rounded-2xl border border-stone-200 bg-white p-8 text-center dark:border-stone-800 dark:bg-stone-900">
        <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
          No words loaded yet
        </h3>
        <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">
          Add custom verbs or adjectives to start building your Practice word set.
        </p>
        {onOpenTool && (
          <button
            type="button"
            onClick={() => onOpenTool('dictionary')}
            className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 transition"
          >
            Add custom words
          </button>
        )}
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-5 dark:border-stone-800 dark:bg-stone-900">
      <div className="flex flex-col gap-3 border-b border-stone-100 pb-4 sm:flex-row sm:items-end sm:justify-between dark:border-stone-800">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
            Practice words
          </div>
          <h3 className="mt-1 text-lg font-semibold text-stone-950 dark:text-stone-50">
            Words in automatic Practice.
          </h3>
          <p className="mt-0.5 text-xs text-stone-600 dark:text-stone-400">
            Textbook order uses the earliest Genki or Minna lesson.
          </p>
        </div>
        <div
          role="group"
          aria-label="Filter words by inclusion"
          className="inline-flex flex-wrap gap-1 rounded-xl border border-stone-200 bg-stone-50 p-1 text-xs dark:border-stone-800 dark:bg-stone-950"
        >
          {[
            { id: 'all', label: `All (${totalWords})` },
            { id: 'included', label: 'Included' },
            { id: 'excluded', label: `${excludedWords} words off` },
          ].map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={statusFilter === option.id}
              onClick={() => {
                setStatusFilter(option.id);
                setVisibleLimit(30);
                setActionMessage('');
              }}
              className={`min-h-8 rounded-lg px-2.5 py-1 font-medium tabular-nums transition ${
                statusFilter === option.id
                  ? 'bg-stone-800 text-white dark:bg-indigo-600'
                  : 'text-stone-600 hover:bg-white dark:text-stone-300 dark:hover:bg-stone-800'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 flex-1 sm:max-w-sm">
          <label htmlFor={searchId} className="sr-only">
            Search words
          </label>
          <input
            id={searchId}
            ref={searchInputRef}
            type="search"
            value={query}
            aria-describedby={`${searchId}-help`}
            onChange={(event) => {
              setQuery(event.target.value);
              setVisibleLimit(30);
              setActionMessage('');
            }}
            placeholder="Search words..."
            className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 transition focus:border-indigo-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:border-stone-800 dark:bg-stone-950 dark:text-stone-100"
          />
          <p id={`${searchId}-help`} className="mt-1 text-xs text-stone-600 dark:text-stone-400">
            Use romaji, kana, kanji, or English. Try iku, いく, or 行く.
          </p>
        </div>
        {sortedWords.length > 0 && (
          <div className="text-xs tabular-nums text-stone-600 dark:text-stone-400">
            Showing {shownCount} of {allMatches.length} match{allMatches.length === 1 ? '' : 'es'}
            {allMatches.length > INVENTORY_CAP ? ` (first ${INVENTORY_CAP})` : ''}
          </div>
        )}
      </div>

      {actionMessage && (
        <div
          role="status"
          aria-live="polite"
          className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/25 dark:text-emerald-300"
        >
          {actionMessage}
        </div>
      )}

      {q && sortedWords.length === 0 && (
        <div className="rounded-xl border border-stone-200 p-4 dark:border-stone-800">
          <p role="status" className="break-words text-sm text-stone-600 dark:text-stone-300">
            No words match “{query.trim()}”. Try romaji, kana, kanji, or English.
          </p>
          <button
            type="button"
            onClick={clearSearch}
            className="mt-3 rounded-lg border border-stone-200 px-3 py-2 text-sm font-semibold text-stone-700 transition hover:bg-stone-50 dark:border-stone-800 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            Clear search
          </button>
        </div>
      )}

      {!q && sortedWords.length === 0 && (
        <div className="rounded-xl border border-stone-200 p-5 text-center dark:border-stone-800">
          <p className="text-sm text-stone-600 dark:text-stone-300">
            {statusFilter === 'excluded'
              ? 'No words are currently excluded from Practice.'
              : 'All words are currently excluded from Practice.'}
          </p>
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className="mt-3 rounded-lg border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-700 transition hover:bg-stone-50 dark:border-stone-800 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            Show all words
          </button>
        </div>
      )}

      <div
        hidden={sortedWords.length === 0}
        className="divide-y divide-stone-100 rounded-xl border border-stone-200 dark:divide-stone-800 dark:border-stone-800"
      >
        {sortedWords.slice(0, visibleLimit).map((word) => {
          const key = wordKey(word);
          const wordLabelId = `${searchId}-word-${key}`;
          const excluded = isWordExcludedFromReview(state, word);
          return (
            <div
              key={key}
              className="flex flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    id={wordLabelId}
                    className="font-semibold text-stone-900 dark:text-stone-100"
                    lang="ja"
                  >
                    {word.dict}
                  </span>
                  <span className="text-sm text-stone-600 dark:text-stone-400" lang="ja">
                    {word.reading}
                  </span>
                  {excluded && (
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                      excluded
                    </span>
                  )}
                </div>
                <div className="mt-0.5 truncate text-xs text-stone-600 dark:text-stone-400">
                  {word.meaning} / {lessonLabel(word)}
                </div>
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  aria-describedby={wordLabelId}
                  onClick={() => practiceInventoryWord(word)}
                  className="min-h-9 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-300"
                >
                  Practice this
                </button>
                <button
                  type="button"
                  aria-describedby={wordLabelId}
                  onClick={() => toggleWord(word)}
                  className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    excluded
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-100 dark:border-stone-800 dark:bg-stone-950 dark:text-stone-300 dark:hover:bg-stone-800'
                  }`}
                >
                  {excluded ? 'Restore' : 'Remove'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {visibleLimit < sortedWords.length && (
        <button
          type="button"
          onClick={() => setVisibleLimit((limit) => limit + 30)}
          className="mt-3 w-full rounded-lg border border-stone-200 px-3 py-2 text-sm font-semibold text-stone-700 transition hover:bg-stone-50 dark:border-stone-800 dark:text-stone-300 dark:hover:bg-stone-800"
        >
          Load 30 more
        </button>
      )}
    </section>
  );
}
