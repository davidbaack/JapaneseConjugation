import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChatPanel } from '../components/ChatPanel.jsx';
import { GodanRowChart } from '../components/GodanRowChart.jsx';
import {
  IconBook,
  IconChat,
  IconChevronDown,
  IconRefresh,
  IconSearch,
  IconSpark,
  IconX,
} from '../components/Icons.jsx';
import { ScriptDisplayParts } from '../components/ScriptDisplay.jsx';
import { getTypeInfo } from '../data/conjugationTypes.js';
import { practiceCategoryForType, regularPracticeTypeIds } from '../data/practiceTaxonomy.js';
import {
  FOUNDATION_CARDS,
  LESSON_SECTIONS,
  LESSON_TRACKS,
  ONBIN_ROWS,
  RU_MASU_DIAGNOSTIC_ROWS,
} from '../data/lessonContent.js';
import { useApp } from '../state/AppStateContext.jsx';
import {
  buildLessonReviewRecommendation,
  buildRuleReviewRecommendation,
} from '../utils/reviewRecommendations.js';
import { parseFormationKeysHash } from '../utils/formationKeys.js';
import { resolveDisplayScripts } from '../utils/practicePrefs.js';
import BeginnerTerms from '../components/BeginnerTerms.jsx';

function LessonExampleWord({ text, reading = '', meaning = '', furigana = null }) {
  const hasReading = reading && reading !== text;
  return (
    <div>
      <div lang={/[\u3040-\u30ff\u3400-\u9fff]/u.test(text) ? 'ja' : undefined}>
        {furigana && hasReading ? <ScriptDisplayParts parts={[{ text, ruby: reading }]} /> : text}
      </div>
      {furigana === null && hasReading ? (
        <div lang="ja" className="mt-0.5 text-xs font-normal text-stone-600 dark:text-stone-400">
          {reading}
        </div>
      ) : null}
      {meaning ? (
        <div className="mt-1 text-xs font-normal text-stone-600 dark:text-stone-400">{meaning}</div>
      ) : null}
    </div>
  );
}

function TypeChip({ id, onGuide }) {
  const type = getTypeInfo(id);
  const guide = !practiceCategoryForType(id) && onGuide;
  const Element = guide ? 'button' : 'span';
  return (
    <Element
      {...(guide
        ? { type: 'button', onClick: () => onGuide(id), 'aria-label': `Guide ${type.label}` }
        : {})}
      title={guide ? `Open ${type.label} in Guide` : type.hint}
      className={
        guide
          ? 'inline-flex min-h-8 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-xs font-semibold text-indigo-700 transition hover:border-indigo-300 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70'
          : 'inline-flex items-center rounded-md border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950 px-2.5 py-1 text-xs font-medium text-stone-600 dark:text-stone-300'
      }
    >
      <span>{type.label}</span>
      {guide && (
        <span aria-hidden="true" className="text-[10px] opacity-80">
          → Guide
        </span>
      )}
    </Element>
  );
}

function PracticeCardReturnPanel({ focus, onGuide, onPractice, onDismiss }) {
  const type = getTypeInfo(focus?.typeId);
  const typeLabel = focus?.typeLabel || type.label || 'this form';
  const word = focus?.word || {};
  return (
    <section
      aria-label="Missed Practice card"
      className="sticky top-2 z-20 mb-4 rounded-xl border border-amber-200 bg-amber-50/95 p-3 shadow-sm backdrop-blur-xs dark:border-amber-900/70 dark:bg-amber-950/90"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-200">
            From your Practice card
          </div>
          <p className="mt-1 text-sm text-stone-700 dark:text-stone-200">
            {word.dict ? (
              <>
                {typeLabel} for{' '}
                <span lang="ja" className="font-semibold text-stone-950 dark:text-stone-50">
                  {word.dict}
                </span>
                {word.reading && word.reading !== word.dict ? (
                  <span lang="ja" className="text-stone-600 dark:text-stone-300">
                    {' '}
                    ({word.reading})
                  </span>
                ) : null}
              </>
            ) : (
              typeLabel
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onGuide?.(focus)}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-semibold text-amber-900 transition hover:bg-amber-50 dark:border-amber-700 dark:bg-stone-950 dark:text-amber-200 dark:hover:bg-amber-950/30"
          >
            <IconSpark className="h-4 w-4" />
            Guide this form
          </button>
          {practiceCategoryForType(focus?.typeId) && (
            <button
              type="button"
              onClick={() => onPractice?.(focus)}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm font-semibold text-indigo-700 transition hover:border-indigo-300 hover:bg-indigo-50 dark:border-indigo-900 dark:bg-stone-950 dark:text-indigo-300 dark:hover:bg-indigo-950/30"
            >
              <IconRefresh className="h-4 w-4" />
              Practice this form
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm font-semibold text-stone-600 transition hover:bg-stone-50 dark:border-stone-800 dark:bg-stone-950 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            Dismiss
          </button>
        </div>
      </div>
    </section>
  );
}

const TRACK_STYLES = {
  beginner: {
    shell: 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/20',
    eyebrow: 'text-emerald-700 dark:text-emerald-300',
    step: 'bg-emerald-600 text-white dark:bg-emerald-400 dark:text-stone-950',
    button:
      'border-emerald-200 bg-white text-emerald-800 hover:border-emerald-300 hover:bg-emerald-50 dark:border-emerald-900 dark:bg-stone-950 dark:text-emerald-300 dark:hover:bg-emerald-950/30',
    primaryButton:
      'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 dark:border-emerald-400 dark:bg-emerald-400 dark:text-stone-950 dark:hover:bg-emerald-300',
  },
  intermediate: {
    shell: 'border-sky-200 bg-sky-50/70 dark:border-sky-900/60 dark:bg-sky-950/20',
    eyebrow: 'text-sky-700 dark:text-sky-300',
    step: 'bg-sky-600 text-white dark:bg-sky-400 dark:text-stone-950',
    button:
      'border-sky-200 bg-white text-sky-800 hover:border-sky-300 hover:bg-sky-50 dark:border-sky-900 dark:bg-stone-950 dark:text-sky-300 dark:hover:bg-sky-950/30',
    primaryButton:
      'border-sky-600 bg-sky-600 text-white hover:bg-sky-700 dark:border-sky-400 dark:bg-sky-400 dark:text-stone-950 dark:hover:bg-sky-300',
  },
  advanced: {
    shell: 'border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/20',
    eyebrow: 'text-amber-800 dark:text-amber-300',
    step: 'bg-amber-500 text-stone-950 dark:bg-amber-300',
    button:
      'border-amber-200 bg-white text-amber-900 hover:border-amber-300 hover:bg-amber-50 dark:border-amber-900 dark:bg-stone-950 dark:text-amber-300 dark:hover:bg-amber-950/30',
    primaryButton:
      'border-amber-500 bg-amber-500 text-stone-950 hover:bg-amber-400 dark:border-amber-300 dark:bg-amber-300 dark:hover:bg-amber-200',
  },
};

function uniqueTypeIds(lessons = []) {
  return [...new Set(lessons.flatMap((lesson) => lesson.typeIds || []))];
}

function TrackCard({ track, lessons, onLearnLesson, onPracticeLesson, onPracticeTrack }) {
  const styles = TRACK_STYLES[track.id] || TRACK_STYLES.beginner;
  const formCount = uniqueTypeIds(lessons).length;

  return (
    <article id={`track-${track.id}`} className={`rounded-2xl border p-4 ${styles.shell}`}>
      <div className={`text-xs font-semibold uppercase tracking-wide ${styles.eyebrow}`}>
        {track.level} track
      </div>
      <h3 className="mt-1 text-lg font-semibold text-stone-950 dark:text-stone-50">
        {track.title}
      </h3>
      <p className="mt-2 text-sm leading-relaxed text-stone-600 dark:text-stone-300">
        {track.summary}
      </p>
      <div className="mt-3 flex items-center justify-between gap-3 text-xs tabular-nums text-stone-600 dark:text-stone-400">
        <span>{lessons.length} lessons</span>
        <span>Covers {formCount} form types</span>
      </div>

      <details className="group mt-3 rounded-xl border border-white/70 bg-white/60 dark:border-stone-800 dark:bg-stone-950/60">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-sm font-semibold text-stone-700 dark:text-stone-200 [&::-webkit-details-marker]:hidden">
          <span>Start with one of {lessons.length} lessons</span>
          <IconChevronDown className="h-4 w-4 shrink-0 text-stone-500 transition-transform group-open:rotate-180 dark:text-stone-400" />
        </summary>
        <ol className="space-y-2 border-t border-stone-200/70 p-2 dark:border-stone-800">
          {lessons.map((lesson, index) => (
            <li
              key={`${track.id}-${lesson.groupId}`}
              className="rounded-xl border border-white/70 bg-white/80 p-3 shadow-sm dark:border-stone-800/80 dark:bg-stone-950/80"
            >
              <div className="flex gap-3">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${styles.step}`}
                >
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-stone-900 dark:text-stone-100">
                    {lesson.title}
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-stone-600 dark:text-stone-400">
                    {lesson.summary}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <a
                      href={`#lesson-${lesson.groupId}`}
                      onClick={() => onLearnLesson(lesson.groupId)}
                      className="inline-flex items-center rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 transition hover:bg-stone-50 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800"
                    >
                      Learn this
                    </a>
                    <button
                      type="button"
                      onClick={() => onPracticeLesson(lesson)}
                      className={`inline-flex items-center rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${styles.primaryButton}`}
                    >
                      {regularPracticeTypeIds(lesson.typeIds).length
                        ? 'Practice this lesson'
                        : 'Guide this lesson'}
                    </button>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </details>
      <button
        type="button"
        onClick={() => onPracticeTrack(track, lessons)}
        className={`mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition ${styles.button}`}
      >
        <IconRefresh className="w-4 h-4" />
        Practice this track
      </button>
      <p className="mt-1.5 text-center text-[11px] font-medium text-stone-600 dark:text-stone-400">
        Replaces your current Practice selection
      </p>
    </article>
  );
}

function lessonMatches(lesson, query) {
  if (!query) return true;
  const haystack = [
    lesson.title,
    lesson.kana,
    lesson.summary,
    lesson.build,
    lesson.variants,
    lesson.watch,
    ...lesson.examples.flat(),
    ...Object.values(lesson.exampleSupport || {}).flatMap((example) => [
      example.reading,
      example.meaning,
      ...example.forms.flat(),
    ]),
    ...lesson.typeIds.map((id) => {
      const type = getTypeInfo(id);
      return `${type.label} ${type.hint}`;
    }),
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(query);
}

export default function LessonsView() {
  const {
    activeGeminiKey: geminiKey,
    addReviewRecommendation,
    allWords,
    clearLearnFocus,
    learnFocus,
    openGuideForRule,
    practicePrefs,
    practiceWord,
    setTab,
    startReviewRecommendation,
  } = useApp();
  const { kanji, kana } = resolveDisplayScripts(practicePrefs);
  const showFurigana = !!practicePrefs?.furigana && kanji && kana;
  const [query, setQuery] = useState('');
  const [showFormationKeys, setShowFormationKeys] = useState(false);
  const [formationKeyHighlight, setFormationKeyHighlight] = useState({ ending: '', row: '' });
  const [openLessonIds, setOpenLessonIds] = useState(() => new Set());
  const [closedInSearchIds, setClosedInSearchIds] = useState(() => new Set());
  const [openAiLessonIds, setOpenAiLessonIds] = useState(() => new Set());
  const lessonRefs = useRef(new Map());
  const lessonMap = useMemo(
    () => new Map(LESSON_SECTIONS.map((lesson) => [lesson.groupId, lesson])),
    [],
  );
  const trackRows = useMemo(
    () =>
      LESSON_TRACKS.map((track) => ({
        track,
        lessons: track.lessonGroupIds.map((groupId) => lessonMap.get(groupId)).filter(Boolean),
      })),
    [lessonMap],
  );
  const filteredLessons = useMemo(() => {
    const q = query.trim().toLowerCase();
    return LESSON_SECTIONS.filter((lesson) => lessonMatches(lesson, q));
  }, [query]);
  const searchActive = query.trim().length > 0;

  useEffect(() => {
    function openFromHash() {
      const hash = window.location.hash;
      const formationKeys = parseFormationKeysHash(hash);
      if (formationKeys) {
        setShowFormationKeys(true);
        setFormationKeyHighlight(formationKeys);
        return;
      }
      const lessonMatch = hash.match(/^#lesson-(.+)$/);
      if (lessonMatch) {
        setOpenLessonIds((prev) => new Set(prev).add(lessonMatch[1]));
      }
    }
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    return () => window.removeEventListener('hashchange', openFromHash);
  }, []);

  const focusedLessonGroupId = learnFocus?.lessonGroupId || '';

  useEffect(() => {
    if (!focusedLessonGroupId) return;
    setOpenLessonIds((prev) => new Set(prev).add(focusedLessonGroupId));
  }, [focusedLessonGroupId]);

  useEffect(() => {
    if (!focusedLessonGroupId) return;
    if (!searchActive && !openLessonIds.has(focusedLessonGroupId)) return;

    const lesson = lessonRefs.current.get(focusedLessonGroupId);
    if (!lesson) return;

    const timer = window.setTimeout(() => {
      if (document.activeElement?.getAttribute('role') === 'tab') return;
      lesson.scrollIntoView({ behavior: 'smooth', block: 'start' });
      try {
        lesson.focus({ preventScroll: true });
      } catch {
        lesson.focus();
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, [focusedLessonGroupId, openLessonIds, searchActive, filteredLessons]);

  function sendLessonRecommendation(lesson, options = {}) {
    const typeIds = regularPracticeTypeIds(lesson.typeIds);
    if (!typeIds.length) {
      openGuideForRule?.(null, lesson.typeIds[0], {
        source: 'learn',
        lessonGroupId: lesson.groupId,
        lessonTitle: lesson.title,
      });
      return;
    }
    const recommendation = buildLessonReviewRecommendation(
      { ...lesson, typeIds },
      allWords,
      options,
    );
    if (!recommendation) return;
    clearLearnFocus?.();
    if (startReviewRecommendation?.(recommendation)) return;
    addReviewRecommendation(recommendation);
    setTab('practice');
  }

  function sendTrackRecommendation(track, lessons) {
    sendLessonRecommendation(
      {
        groupId: `track-${track.id}`,
        title: `${track.level} track`,
        typeIds: uniqueTypeIds(lessons),
      },
      { suggestedCount: track.suggestedCount, wordLimit: track.wordLimit },
    );
  }

  function guideFocusedRule(focus) {
    if (!focus) return;
    openGuideForRule?.(focus.word, focus.typeId, {
      source: 'learn-return',
      lessonGroupId: focus.lessonGroupId,
      lessonTitle: focus.lessonTitle,
      typeLabel: focus.typeLabel,
    });
    clearLearnFocus?.();
  }

  function practiceFocusedRule(focus) {
    if (!focus) return;
    if (!practiceCategoryForType(focus.typeId)) {
      guideFocusedRule(focus);
      return;
    }
    if (focus.word && practiceWord) {
      practiceWord(focus.word, focus.typeId, { source: 'learn-return' });
      clearLearnFocus?.();
      return;
    }
    const recommendation = buildRuleReviewRecommendation(focus, allWords, {
      suggestedCount: 8,
      wordLimit: 10,
    });
    if (!recommendation) return;
    clearLearnFocus?.();
    if (startReviewRecommendation?.(recommendation)) return;
    addReviewRecommendation(recommendation);
    setTab('practice');
  }

  function openLesson(groupId) {
    if (query) {
      setQuery('');
      setClosedInSearchIds(new Set());
    }
    setOpenLessonIds((prev) => {
      const next = new Set(prev);
      next.add(groupId);
      return next;
    });
  }

  function toggleLesson(groupId) {
    if (searchActive) {
      setClosedInSearchIds((prev) => {
        const next = new Set(prev);
        if (next.has(groupId)) next.delete(groupId);
        else next.add(groupId);
        return next;
      });
      return;
    }
    setOpenLessonIds((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      return next;
    });
  }

  return (
    <div className="space-y-4">
      <section className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5">
        <div className="max-w-2xl">
          <div className="flex items-center gap-2 text-sm font-medium text-indigo-600 dark:text-indigo-400">
            <IconBook className="w-4 h-4" />
            Learn
          </div>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-stone-950 dark:text-stone-50">
            Conjugation formation guide
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-stone-600 dark:text-stone-300">
            Follow a track when you want a learning path, or search the rule index when you need a
            specific form. Each lesson can select its matching forms in Practice.
          </p>
        </div>
      </section>

      <details className="group rounded-xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-stone-700 dark:text-stone-200 [&::-webkit-details-marker]:hidden">
          <span>What do dictionary, plain, ichidan and godan mean?</span>
          <IconChevronDown className="h-4 w-4 shrink-0 text-stone-500 transition-transform group-open:rotate-180 dark:text-stone-400" />
        </summary>
        <div className="border-t border-stone-100 p-4 dark:border-stone-800">
          <BeginnerTerms />
        </div>
      </details>

      {learnFocus?.source === 'practice-result' && learnFocus?.lessonGroupId && (
        <PracticeCardReturnPanel
          focus={learnFocus}
          onGuide={guideFocusedRule}
          onPractice={practiceFocusedRule}
          onDismiss={clearLearnFocus}
        />
      )}

      <section aria-labelledby="lesson-tracks-heading">
        <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3
              id="lesson-tracks-heading"
              className="text-lg font-semibold text-stone-950 dark:text-stone-50"
            >
              Guided lesson tracks
            </h3>
            <p className="text-sm text-stone-600 dark:text-stone-300">
              Pick a level, learn one section, then send the matching forms to Practice.
            </p>
          </div>
        </div>
        <div className="grid gap-3 lg:grid-cols-3">
          {trackRows.map(({ track, lessons }) => (
            <TrackCard
              key={track.id}
              track={track}
              lessons={lessons}
              onLearnLesson={openLesson}
              onPracticeLesson={sendLessonRecommendation}
              onPracticeTrack={sendTrackRecommendation}
            />
          ))}
        </div>
      </section>

      <div className="space-y-4">
        <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-3.5">
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor="lesson-search"
              className="block text-xs font-semibold uppercase tracking-wide text-stone-600 dark:text-stone-400"
            >
              Find a rule
            </label>
            {searchActive && (
              <span
                role="status"
                aria-live="polite"
                className="text-xs tabular-nums text-stone-500 dark:text-stone-400"
              >
                {filteredLessons.length} {filteredLessons.length === 1 ? 'lesson' : 'lessons'}
              </span>
            )}
          </div>
          <div className="relative mt-2">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              id="lesson-search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setClosedInSearchIds(new Set());
              }}
              placeholder="potential, て, passive..."
              className="w-full rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950 py-2 pl-9 pr-9 text-sm text-stone-900 dark:text-stone-100 transition focus:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/40"
            />
            {searchActive && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setClosedInSearchIds(new Set());
                }}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
              >
                <IconX className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="space-y-4">
          <section
            id="formation-keys"
            className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <IconSpark className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h3 className="font-semibold text-stone-950 dark:text-stone-50">Formation keys</h3>
              </div>
              <button
                type="button"
                aria-expanded={showFormationKeys}
                aria-controls="formation-keys-panel"
                onClick={() => setShowFormationKeys((current) => !current)}
                className="inline-flex min-h-10 items-center justify-center rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-sm font-semibold text-stone-700 transition hover:border-indigo-300 hover:bg-indigo-50 dark:border-stone-800 dark:bg-stone-950 dark:text-stone-200 dark:hover:bg-indigo-950/25"
              >
                {showFormationKeys ? 'Hide keys' : 'Open keys'}
              </button>
            </div>
            <p className="mt-2 max-w-2xl text-sm text-stone-600 dark:text-stone-300">
              Use these stem, row-shift, and sound-change notes when a lesson needs a quick
              refresher.
            </p>

            {showFormationKeys && (
              <div id="formation-keys-panel">
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {FOUNDATION_CARDS.map((card) => (
                    <div
                      key={card.title}
                      className="rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950 p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-semibold text-stone-900 dark:text-stone-100">
                          {card.title}
                        </h4>
                        <span className="rounded-md bg-white dark:bg-stone-900 px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                          {card.badge}
                        </span>
                      </div>
                      <p className="mt-2 text-sm leading-relaxed text-stone-600 dark:text-stone-300">
                        {card.pattern}
                      </p>
                      <div
                        lang="ja"
                        className="mt-3 rounded-lg border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 px-3 py-2 text-sm font-medium text-stone-900 dark:text-stone-100"
                      >
                        {card.example}
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-stone-600">{card.note}</p>
                    </div>
                  ))}
                </div>

                <div className="mt-4 grid gap-3 xl:grid-cols-2">
                  <div className="xl:col-span-2">
                    <GodanRowChart
                      highlightEnding={formationKeyHighlight.ending}
                      highlightRow={formationKeyHighlight.row}
                    />
                  </div>

                  <div className="rounded-xl border border-stone-200 dark:border-stone-800 overflow-hidden">
                    <div className="bg-stone-50 dark:bg-stone-950 px-4 py-2 text-sm font-semibold text-stone-800 dark:text-stone-200">
                      Te and ta sound changes
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[28rem] text-sm">
                        <caption className="sr-only">Te and ta sound changes</caption>
                        <thead className="text-left text-xs uppercase tracking-wide text-stone-600 dark:text-stone-400">
                          <tr>
                            <th scope="col" className="px-4 py-2 font-medium">
                              ending
                            </th>
                            <th scope="col" className="px-4 py-2 font-medium">
                              て
                            </th>
                            <th scope="col" className="px-4 py-2 font-medium">
                              た
                            </th>
                            <th scope="col" className="px-4 py-2 font-medium">
                              example
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                          {ONBIN_ROWS.map((row) => (
                            <tr key={row.ending}>
                              <td
                                lang="ja"
                                className="px-4 py-2 font-semibold text-stone-800 dark:text-stone-100"
                              >
                                {row.ending}
                              </td>
                              <td
                                lang="ja"
                                className="px-4 py-2 text-stone-600 dark:text-stone-300"
                              >
                                {row.te}
                              </td>
                              <td
                                lang="ja"
                                className="px-4 py-2 text-stone-600 dark:text-stone-300"
                              >
                                {row.ta}
                              </td>
                              <td lang="ja" className="px-4 py-2 text-stone-600">
                                {row.example}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                <div className="mt-4 overflow-hidden rounded-xl border border-stone-200 dark:border-stone-800">
                  <div className="bg-stone-50 dark:bg-stone-950 px-4 py-2 text-sm font-semibold text-stone-800 dark:text-stone-200">
                    る-verb traps: masu check
                  </div>
                  <div className="grid gap-4 p-4 lg:grid-cols-[16rem_1fr]">
                    <div className="text-sm leading-relaxed text-stone-600 dark:text-stone-300">
                      <p>
                        <span className="font-semibold text-stone-800 dark:text-stone-100">
                          -いる/-える is a clue, not a guarantee.
                        </span>{' '}
                        If the polite form keeps the same stem before ます, it behaves as ichidan.
                        If final る becomes り before ます, it is godan.
                      </p>
                      <p className="mt-2 text-xs text-stone-600 dark:text-stone-400">
                        Kanji and okurigana help, but pairs like 切る and 着る still need the
                        dictionary group or a known polite form.
                      </p>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[34rem] text-sm">
                        <caption className="sr-only">Ru-verb masu diagnostic examples</caption>
                        <thead className="text-left text-xs uppercase tracking-wide text-stone-600 dark:text-stone-400">
                          <tr>
                            <th scope="col" className="px-3 py-2 font-medium">
                              dictionary
                            </th>
                            <th scope="col" className="px-3 py-2 font-medium">
                              ます form
                            </th>
                            <th scope="col" className="px-3 py-2 font-medium">
                              class
                            </th>
                            <th scope="col" className="px-3 py-2 font-medium">
                              why
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                          {RU_MASU_DIAGNOSTIC_ROWS.map((row) => (
                            <tr key={`${row.dict}-${row.group}`}>
                              <td
                                lang="ja"
                                className="px-3 py-2 font-semibold text-stone-800 dark:text-stone-100"
                              >
                                {row.dict}
                              </td>
                              <td
                                lang="ja"
                                className="px-3 py-2 text-stone-700 dark:text-stone-200"
                              >
                                {row.polite}
                              </td>
                              <td className="px-3 py-2">
                                <span
                                  className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                                    row.group === 'ichidan'
                                      ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/25 dark:text-emerald-300'
                                      : 'bg-amber-50 text-amber-800 dark:bg-amber-950/25 dark:text-amber-300'
                                  }`}
                                >
                                  {row.group}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-stone-600 dark:text-stone-300">
                                {row.clue}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>

          {filteredLessons.map((lesson) => {
            const isOpen = searchActive
              ? !closedInSearchIds.has(lesson.groupId)
              : openLessonIds.has(lesson.groupId);
            const toggleLabel = isOpen ? 'Hide lesson' : 'Learn this';
            const aiOpen = openAiLessonIds.has(lesson.groupId);

            return (
              <article
                id={`lesson-${lesson.groupId}`}
                key={lesson.groupId}
                ref={(node) => {
                  if (node) {
                    lessonRefs.current.set(lesson.groupId, node);
                  } else {
                    lessonRefs.current.delete(lesson.groupId);
                  }
                }}
                tabIndex={focusedLessonGroupId === lesson.groupId ? -1 : undefined}
                className="scroll-mt-4 bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800"
              >
                <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div
                      lang="ja"
                      className="text-sm font-medium text-indigo-600 dark:text-indigo-400"
                    >
                      {lesson.kana}
                    </div>
                    <h3 className="mt-1 text-xl font-semibold text-stone-950 dark:text-stone-50">
                      {lesson.title}
                    </h3>
                    <p className="mt-2 max-w-3xl text-sm leading-relaxed text-stone-600 dark:text-stone-300">
                      {lesson.summary}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`lesson-panel-${lesson.groupId}`}
                    onClick={() => toggleLesson(lesson.groupId)}
                    className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-sm font-semibold text-stone-700 transition hover:border-indigo-300 hover:bg-indigo-50 dark:border-stone-800 dark:bg-stone-950 dark:text-stone-200 dark:hover:bg-indigo-950/25"
                  >
                    {toggleLabel}
                  </button>
                </div>
                {isOpen && (
                  <div
                    id={`lesson-panel-${lesson.groupId}`}
                    className="border-t border-stone-100 p-5 pt-4 dark:border-stone-800"
                  >
                    <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3 dark:border-indigo-950 dark:bg-indigo-950/20">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <div className="text-xs font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
                            Learn this, then practice this
                          </div>
                          <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
                            {regularPracticeTypeIds(lesson.typeIds).length
                              ? 'Read the rule below, then practice its category.'
                              : 'Read the rule below, then try an exercise in Guide.'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => sendLessonRecommendation(lesson)}
                          className="inline-flex items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-sm font-semibold text-indigo-700 transition hover:border-indigo-300 hover:bg-indigo-50 dark:border-indigo-900 dark:bg-stone-950 dark:text-indigo-300 dark:hover:bg-indigo-950/30"
                        >
                          <IconRefresh className="w-4 h-4" />
                          {regularPracticeTypeIds(lesson.typeIds).length
                            ? 'Practice this'
                            : 'Guide this'}
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 grid gap-3 md:grid-cols-3">
                      <div className="rounded-xl border border-stone-200 dark:border-stone-800 p-3">
                        <div className="text-xs font-semibold uppercase tracking-wide text-stone-600">
                          Build
                        </div>
                        <p className="mt-2 text-sm leading-relaxed text-stone-700 dark:text-stone-300">
                          {lesson.build}
                        </p>
                      </div>
                      <div className="rounded-xl border border-stone-200 dark:border-stone-800 p-3">
                        <div className="text-xs font-semibold uppercase tracking-wide text-stone-600">
                          Variants
                        </div>
                        <p className="mt-2 text-sm leading-relaxed text-stone-700 dark:text-stone-300">
                          {lesson.variants}
                        </p>
                      </div>
                      <div className="rounded-xl border border-stone-200 dark:border-stone-800 p-3">
                        <div className="text-xs font-semibold uppercase tracking-wide text-stone-600">
                          Watch
                        </div>
                        <p className="mt-2 text-sm leading-relaxed text-stone-700 dark:text-stone-300">
                          {lesson.watch}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 overflow-x-auto rounded-xl border border-stone-200 dark:border-stone-800">
                      <table className="w-full text-sm">
                        <caption className="sr-only">{lesson.title} examples</caption>
                        <thead className="bg-stone-50 dark:bg-stone-950 text-left text-xs uppercase tracking-wide text-stone-600 dark:text-stone-400">
                          <tr>
                            <th scope="col" className="px-4 py-2 font-medium">
                              base
                            </th>
                            <th scope="col" className="px-4 py-2 font-medium">
                              forms
                            </th>
                            <th scope="col" className="px-4 py-2 font-medium hidden sm:table-cell">
                              why
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                          {lesson.examples.map(([base, forms, why]) => {
                            const support = lesson.exampleSupport?.[base];
                            return (
                              <tr key={`${lesson.groupId}-${base}`}>
                                <td className="px-4 py-3 align-top font-semibold text-stone-900 dark:text-stone-100">
                                  <LessonExampleWord
                                    text={base}
                                    reading={support?.reading}
                                    meaning={support?.meaning}
                                    furigana={lesson.exampleFurigana ? showFurigana : null}
                                  />
                                </td>
                                <td className="px-4 py-3 align-top text-stone-700 dark:text-stone-300">
                                  {support ? (
                                    <div className="space-y-3">
                                      {forms.split(' / ').map((form, index) => (
                                        <LessonExampleWord
                                          key={form}
                                          text={form}
                                          reading={support.forms[index]?.[0]}
                                          meaning={support.forms[index]?.[1]}
                                          furigana={lesson.exampleFurigana ? showFurigana : null}
                                        />
                                      ))}
                                    </div>
                                  ) : (
                                    <LessonExampleWord text={forms} />
                                  )}
                                  {why && (
                                    <div className="mt-2 border-t border-stone-100 pt-1.5 text-xs text-stone-600 dark:border-stone-800 dark:text-stone-400 sm:hidden">
                                      <span className="font-semibold text-stone-700 dark:text-stone-300">
                                        Why:{' '}
                                      </span>
                                      {why}
                                    </div>
                                  )}
                                </td>
                                <td className="px-4 py-3 align-top text-stone-600 dark:text-stone-400 hidden sm:table-cell">
                                  {why}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {lesson.contextExamples?.length > 0 && (
                      <section className="mt-4">
                        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-600 dark:text-stone-400">
                          Use it in context
                        </h4>
                        <ul className="grid gap-3 md:grid-cols-2">
                          {lesson.contextExamples.map((example) => (
                            <li
                              key={`${lesson.groupId}-${example.japanese}`}
                              className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3 dark:border-indigo-900/60 dark:bg-indigo-950/20"
                            >
                              <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                                {example.situation}
                              </div>
                              <p
                                lang="ja"
                                className="mt-2 text-base font-semibold leading-relaxed text-stone-950 dark:text-stone-50"
                              >
                                {showFurigana && example.parts ? (
                                  <ScriptDisplayParts parts={example.parts} />
                                ) : (
                                  example.japanese
                                )}
                              </p>
                              <p className="mt-1 text-sm text-stone-700 dark:text-stone-300">
                                {example.english}
                              </p>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}

                    <div className="mt-4">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div className="text-xs font-semibold uppercase tracking-wide text-stone-600 dark:text-stone-400">
                          Forms covered
                        </div>
                        <div className="text-xs tabular-nums text-stone-600 dark:text-stone-400">
                          {lesson.typeIds.length} total
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {lesson.typeIds.map((id) => (
                          <TypeChip
                            key={id}
                            id={id}
                            onGuide={(typeId) =>
                              openGuideForRule?.(null, typeId, {
                                source: 'learn',
                                lessonGroupId: lesson.groupId,
                                lessonTitle: lesson.title,
                              })
                            }
                          />
                        ))}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-4 dark:border-stone-800">
                      <button
                        type="button"
                        onClick={() => sendLessonRecommendation(lesson)}
                        className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700"
                      >
                        <IconRefresh className="w-4 h-4" />
                        {regularPracticeTypeIds(lesson.typeIds).length
                          ? `Practice ${lesson.title}`
                          : `Guide ${lesson.title}`}
                      </button>
                      {geminiKey && !aiOpen && (
                        <button
                          type="button"
                          onClick={() =>
                            setOpenAiLessonIds((prev) => new Set(prev).add(lesson.groupId))
                          }
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-50 dark:border-indigo-900 dark:bg-stone-950 dark:text-indigo-300 dark:hover:bg-indigo-950/30"
                        >
                          <IconChat className="h-4 w-4" />
                          Ask AI about this rule
                        </button>
                      )}
                    </div>
                    {geminiKey && aiOpen && (
                      <ChatPanel
                        mode="lesson"
                        lesson={lesson}
                        geminiKey={geminiKey}
                        practicePrefs={practicePrefs}
                      />
                    )}
                  </div>
                )}
              </article>
            );
          })}

          {filteredLessons.length === 0 && (
            <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-8 text-center">
              <div className="text-sm font-medium text-stone-800 dark:text-stone-200">
                No lesson matched that search.
              </div>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setClosedInSearchIds(new Set());
                }}
                className="mt-3 min-h-10 rounded-lg border border-stone-200 px-3 py-2 text-sm text-stone-600 transition hover:bg-stone-50 dark:border-stone-800 dark:text-stone-300 dark:hover:bg-stone-800"
              >
                Clear search
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
