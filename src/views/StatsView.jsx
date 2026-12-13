import React, { useState } from 'react';
import { FORM_GROUPS, getTypeInfo } from '../data/conjugationTypes.js';
import { practiceCategoryForType, regularPracticeTypeIds } from '../data/practiceTaxonomy.js';
import { useApp } from '../state/AppStateContext.jsx';
import {
  accuracyForTotals,
  evidenceLabelForTotals,
  normalizePracticeStats,
  practiceTrendDays,
  totalsForPracticeTopic,
} from '../utils/practiceStats.js';

function attemptCount(count) {
  return `${count} ${count === 1 ? 'attempt' : 'attempts'}`;
}

function StatTile({ label, value, detail, compactValue = false }) {
  return (
    <div className="rounded-xl border border-stone-200 bg-white px-3 py-3 dark:border-stone-800 dark:bg-stone-900">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400">
        {label}
      </div>
      <div
        className={`mt-1 font-semibold tabular-nums text-stone-950 dark:text-stone-50 ${
          compactValue ? 'text-base leading-snug sm:text-lg' : 'text-xl'
        }`}
      >
        {value}
      </div>
      {detail && (
        <div className="mt-0.5 text-xs tabular-nums text-stone-600 dark:text-stone-400">
          {detail}
        </div>
      )}
    </div>
  );
}

function recentComparison(recent = []) {
  const answered = recent.filter((row) => typeof row.correct === 'boolean');
  const current = answered.slice(0, 20);
  const previous = answered.slice(20, 40);
  const accuracy = (rows) =>
    rows.length ? Math.round((rows.filter((row) => row.correct).length / rows.length) * 100) : 0;
  const currentAccuracy = accuracy(current);
  const previousAccuracy = accuracy(previous);
  return {
    currentCount: current.length,
    previousCount: previous.length,
    currentAccuracy,
    previousAccuracy,
    change: current.length >= 5 && previous.length >= 5 ? currentAccuracy - previousAccuracy : null,
  };
}

function topicTrend(recent, topic) {
  const typeIds = new Set(topic.typeIds || []);
  const rows = recent.filter((row) => typeIds.has(row.typeId));
  const current = rows.slice(0, 10);
  const previous = rows.slice(10, 20);
  if (current.length < 3 || previous.length < 3) return null;
  const accuracy = (items) =>
    Math.round((items.filter((row) => row.correct).length / items.length) * 100);
  return accuracy(current) - accuracy(previous);
}

function modeTotals(stats, modes) {
  const totals = { attempted: 0, correct: 0, responseMs: 0, byMode: {} };
  for (const mode of modes) {
    const row = stats.lifetime.byMode?.[mode];
    totals.attempted += Number(row?.attempted) || 0;
    totals.correct += Number(row?.correct) || 0;
    totals.responseMs += Number(row?.responseMs) || 0;
  }
  return totals;
}

function ModeCard({ label, totals, detail }) {
  const accuracy = accuracyForTotals(totals);
  const sparseNote =
    totals.attempted > 0 && totals.attempted < 3 ? ` · ${evidenceLabelForTotals(totals)}` : '';
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-900">
      <div className="flex items-baseline justify-between gap-3">
        <div className="text-sm font-semibold text-stone-800 dark:text-stone-100">{label}</div>
        <div className="text-sm font-semibold tabular-nums text-stone-950 dark:text-stone-50">
          {totals.attempted ? `${accuracy}%` : 'New'}
        </div>
      </div>
      <div className="mt-1 text-xs tabular-nums text-stone-600 dark:text-stone-400">
        {totals.correct} right / {attemptCount(totals.attempted)}
        {sparseNote}
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={totals.attempted ? accuracy : 0}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800"
      >
        <span
          className="block h-full rounded-full bg-indigo-500 dark:bg-indigo-400"
          style={{ width: `${totals.attempted ? accuracy : 0}%` }}
        />
      </div>
      <div className="mt-2 text-xs text-stone-600 dark:text-stone-400">{detail}</div>
    </div>
  );
}

function TrendChart({ rows }) {
  const total = rows.reduce((sum, row) => sum + row.attempted, 0);
  const [selectedKey, setSelectedKey] = useState('');
  const activeRow = rows.find((row) => row.key === selectedKey) || null;
  const lastIndex = rows.length - 1;

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
            Trend
          </div>
          <h3 className="mt-1 text-lg font-semibold text-stone-950 dark:text-stone-50">
            Accuracy over the last 14 days
          </h3>
        </div>
        <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold tabular-nums text-stone-700 dark:bg-stone-800 dark:text-stone-200">
          {total} {total === 1 ? 'answer' : 'answers'}
        </span>
      </div>
      {total ? (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-stone-600 dark:text-stone-400">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
              80%+
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
              60–79%
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
              Under 60%
            </span>
            <span className="ml-auto hidden sm:inline">Select a day for details</span>
          </div>
          <div
            className="mt-3 grid h-44 grid-cols-[repeat(14,minmax(0,1fr))] items-end gap-1"
            role="group"
            aria-label="Answer activity over the last 14 days"
          >
            {rows.map((row, idx) => {
              const isToday = idx === lastIndex;
              const isSelected = activeRow?.key === row.key;
              const barColor = !row.attempted
                ? 'bg-stone-200 dark:bg-stone-700'
                : row.accuracy >= 80
                  ? 'bg-emerald-500 dark:bg-emerald-400'
                  : row.accuracy >= 60
                    ? 'bg-amber-500 dark:bg-amber-400'
                    : 'bg-rose-500 dark:bg-rose-400';
              return (
                <button
                  key={row.key}
                  type="button"
                  onClick={() => setSelectedKey(isSelected ? '' : row.key)}
                  aria-pressed={isSelected}
                  aria-label={`${row.attempted ? `${row.attempted} ` : ''}${row.label} (${row.key})${isToday ? ', Today' : ''}: ${attemptCount(row.attempted)}${row.attempted ? `, ${row.accuracy}% right` : ''}`}
                  title={`${row.key}: ${attemptCount(row.attempted)}${row.attempted ? `, ${row.accuracy}% right` : ''}`}
                  className={`flex h-full min-w-0 flex-col justify-end gap-1 rounded-md p-0.5 transition hover:bg-stone-100/80 dark:hover:bg-stone-800/60 ${
                    isSelected ? 'ring-2 ring-indigo-500' : ''
                  }`}
                >
                  <span className="block w-full text-center text-[11px] font-medium tabular-nums text-stone-600 dark:text-stone-400">
                    {row.attempted || ''}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`block w-full rounded-t-md transition-[height] ${barColor}`}
                    style={{
                      height: `${row.attempted ? Math.max(8, (row.accuracy / 100) * 108) : 4}px`,
                    }}
                  />
                  <span
                    className={`block w-full truncate text-center text-[11px] ${
                      isToday
                        ? 'font-semibold text-indigo-700 dark:text-indigo-300'
                        : 'text-stone-600 dark:text-stone-400'
                    }`}
                  >
                    {row.label}
                  </span>
                </button>
              );
            })}
          </div>
          {activeRow && (
            <div
              role="status"
              aria-live="polite"
              className="mt-3 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs tabular-nums text-stone-700 dark:border-stone-800 dark:bg-stone-950/50 dark:text-stone-200"
            >
              <span className="font-semibold">{activeRow.key}</span>:{' '}
              {attemptCount(activeRow.attempted)}
              {activeRow.attempted > 0 ? ` · ${activeRow.accuracy}% right` : ' · No answers'}
            </div>
          )}
        </>
      ) : (
        <div className="mt-4 rounded-xl border border-dashed border-stone-300 px-4 py-8 text-center dark:border-stone-700">
          <div className="text-sm font-semibold text-stone-700 dark:text-stone-200">
            Your trend starts with your next answer.
          </div>
          <div className="mt-1 text-xs text-stone-600 dark:text-stone-400">
            This chart will show how your accuracy changes as you keep practicing.
          </div>
        </div>
      )}
    </section>
  );
}

export function StatsDashboard({
  state,
  allWords = [],
  onPracticeTopic,
  onGuideTopic,
  onPracticeMiss,
  onContinuePractice,
}) {
  const [showUnstartedTopics, setShowUnstartedTopics] = useState(false);
  const stats = normalizePracticeStats(state.practiceStats);
  const comparison = recentComparison(stats.recent);
  const trendRows = practiceTrendDays(stats, 14);
  const topicRows = FORM_GROUPS.map((topic) => ({
    ...topic,
    canPractice: topic.typeIds.some(practiceCategoryForType),
    totals: totalsForPracticeTopic(stats, topic),
    trend: topicTrend(stats.recent, topic),
  })).sort(
    (a, b) =>
      Number(b.totals.attempted > 0) - Number(a.totals.attempted > 0) ||
      b.totals.attempted - a.totals.attempted,
  );
  const practiceTopicRows = topicRows.filter((row) => row.canPractice);
  const guideOnlyTopicRows = topicRows.filter((row) => !row.canPractice);
  const visiblePracticeTopics =
    stats.lifetime.attempted === 0 && !showUnstartedTopics ? [] : practiceTopicRows;

  const ratedTopics = topicRows.filter((row) => row.totals.attempted >= 3);
  const strongest = [...ratedTopics].sort(
    (a, b) => accuracyForTotals(b.totals) - accuracyForTotals(a.totals),
  )[0];
  const practiceTopics = practiceTopicRows
    .map((topic) => ({
      ...topic,
      totals: totalsForPracticeTopic(stats, {
        ...topic,
        typeIds: regularPracticeTypeIds(topic.typeIds),
      }),
    }))
    .filter((topic) => topic.totals.attempted >= 3);
  const weakest = [...practiceTopics].sort(
    (a, b) => accuracyForTotals(a.totals) - accuracyForTotals(b.totals),
  )[0];
  const production = modeTotals(stats, ['input', 'speak']);
  const recognition = modeTotals(stats, ['choice', 'listening']);
  const selfCheck = modeTotals(stats, ['self-check']);
  const recentMisses = stats.recent.filter((row) => !row.correct).slice(0, 5);
  const recentMissTopic = recentMisses
    .filter((row) => practiceCategoryForType(row.typeId))
    .map((row) =>
      FORM_GROUPS.find((topic) => topic.id === row.topicId || topic.typeIds.includes(row.typeId)),
    )
    .find(Boolean);
  const recommendedTopic = weakest || recentMissTopic;
  const singleHighAccuracyTopic =
    weakest && practiceTopics.length === 1 && accuracyForTotals(weakest.totals) >= 90;
  const recommendationReason = weakest
    ? practiceTopics.length === 1
      ? 'Your only Practice topic with at least 3 attempts so far.'
      : 'Your lowest-accuracy Practice topic among those with at least 3 attempts.'
    : recentMissTopic
      ? 'Try a topic from your recent misses. More answers are needed to compare topic accuracy.'
      : 'Keep your current Practice selection. More answers will help identify a useful next topic.';

  const accuracyDetail =
    stats.lifetime.attempted >= 3
      ? `${stats.lifetime.correct} right / ${attemptCount(stats.lifetime.attempted)}`
      : evidenceLabelForTotals(stats.lifetime);
  const recentDetail =
    comparison.currentCount === 0
      ? 'More answers needed for a trend'
      : comparison.currentCount < 3
        ? `${attemptCount(comparison.currentCount)} · ${evidenceLabelForTotals({ attempted: comparison.currentCount, correct: Math.round((comparison.currentAccuracy / 100) * comparison.currentCount) })}`
        : comparison.change == null
          ? `${attemptCount(comparison.currentCount)} · more answers needed for a trend`
          : `${attemptCount(comparison.currentCount)} · ${comparison.change >= 0 ? '+' : ''}${comparison.change} points`;

  return (
    <section className="space-y-4" aria-label="Stats dashboard">
      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-[linear-gradient(135deg,rgba(255,255,255,1),rgba(236,253,245,0.82))] p-4 shadow-sm dark:border-stone-800 dark:bg-[linear-gradient(135deg,rgba(28,25,23,1),rgba(6,78,59,0.18))] sm:p-5">
        <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr] lg:items-end">
          <div>
            <div className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700 dark:text-emerald-300">
              Lifetime progress
            </div>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight text-stone-950 dark:text-stone-50">
              See what is getting easier.
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-stone-600 dark:text-stone-300">
              Every answer contributes to your long-term picture. Recent results sit beside lifetime
              evidence so a difficult day never erases real progress.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <StatTile label="Answers" value={stats.lifetime.attempted} detail="lifetime" />
            <StatTile
              label="Accuracy"
              value={stats.lifetime.attempted ? `${accuracyForTotals(stats.lifetime)}%` : 'New'}
              detail={accuracyDetail}
            />
            <StatTile
              label="Recent 20"
              value={comparison.currentCount ? `${comparison.currentAccuracy}%` : 'New'}
              detail={recentDetail}
            />
            <StatTile
              label="Strongest"
              compactValue
              value={strongest?.label || 'Gathering data'}
              detail={
                strongest
                  ? `${accuracyForTotals(strongest.totals)}% right · ${attemptCount(strongest.totals.attempted)}`
                  : ''
              }
            />
          </div>
        </div>
      </div>

      <section
        aria-label="Recommended next step"
        className={`flex flex-col gap-3 rounded-2xl border px-4 py-3 text-left sm:flex-row sm:items-center sm:justify-between ${
          singleHighAccuracyTopic
            ? 'border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/20'
            : 'border-amber-200 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/20'
        }`}
      >
        <div className="min-w-0">
          <div
            className={`text-[11px] font-semibold uppercase tracking-wider ${
              singleHighAccuracyTopic
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-amber-800 dark:text-amber-300'
            }`}
          >
            {singleHighAccuracyTopic
              ? 'Keep building breadth'
              : weakest
                ? 'Worth another look'
                : recentMissTopic
                  ? 'Revisit a recent miss'
                  : 'Next step'}
          </div>
          <div
            className={`mt-0.5 text-sm font-semibold tabular-nums ${
              singleHighAccuracyTopic
                ? 'text-emerald-950 dark:text-emerald-100'
                : 'text-amber-950 dark:text-amber-100'
            }`}
          >
            {weakest
              ? `${weakest.label} · ${accuracyForTotals(weakest.totals)}% right across ${attemptCount(weakest.totals.attempted)}`
              : recentMissTopic?.label || 'Keep practicing'}
          </div>
          <p
            className={`mt-1 text-xs leading-relaxed ${
              singleHighAccuracyTopic
                ? 'text-emerald-800 dark:text-emerald-200'
                : 'text-amber-900 dark:text-amber-200'
            }`}
          >
            {recommendationReason}
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            recommendedTopic ? onPracticeTopic?.(recommendedTopic.id) : onContinuePractice?.()
          }
          className={`inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
            singleHighAccuracyTopic
              ? 'bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-500 dark:text-stone-950 dark:hover:bg-emerald-400'
              : 'bg-amber-800 text-white hover:bg-amber-900 dark:bg-amber-400 dark:text-stone-950 dark:hover:bg-amber-300'
          }`}
        >
          {recommendedTopic ? `Practice ${recommendedTopic.label}` : 'Continue practice'}
        </button>
      </section>

      <TrendChart rows={trendRows} />

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 dark:border-stone-800 dark:bg-stone-950/40">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400">
            By answer style
          </h3>
          <div className="mt-3 grid gap-2">
            <ModeCard
              label="Typed and spoken production"
              totals={production}
              detail="Recall the form yourself"
            />
            <ModeCard
              label="Choice and listening"
              totals={recognition}
              detail="Recognize the right form"
            />
            {selfCheck.attempted > 0 && (
              <ModeCard label="Self-check" totals={selfCheck} detail="Learner-rated answers" />
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400">
            Recent misses
          </h3>
          {recentMisses.length ? (
            <div className="mt-3 space-y-2">
              {recentMisses.map((row, index) => {
                const legacyMistake =
                  row.id && !row.miss
                    ? state.mistakes?.find((miss) => miss.lastAttemptId === row.id)
                    : null;
                const wordText =
                  typeof row.miss?.word === 'string' ? row.miss.word : legacyMistake?.dict;
                const matchedWord =
                  wordText && allWords.length
                    ? allWords.find((item) => item.dict === wordText) || null
                    : null;
                const source =
                  row.miss?.source ||
                  (legacyMistake && (legacyMistake.dimension === 'guide' ? 'guide' : 'practice'));
                const sourceLabel =
                  source === 'guide'
                    ? 'Guide'
                    : source === 'practice'
                      ? 'Practice'
                      : 'Source unavailable';
                const canPracticeMiss = !!matchedWord && !!row.typeId && !!onPracticeMiss;
                return (
                  <div
                    key={row.id || `${row.at}-${row.typeId}-${index}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-100 bg-rose-50/60 px-3 py-2 text-xs dark:border-rose-900/50 dark:bg-rose-950/15"
                  >
                    <div className="min-w-0 break-words">
                      <div
                        className="font-medium text-rose-900 dark:text-rose-100"
                        lang={wordText ? 'ja' : undefined}
                      >
                        {wordText || 'Word unavailable'}
                      </div>
                      <div className="mt-0.5 text-rose-800 dark:text-rose-200">
                        {getTypeInfo(row.typeId).label} · {sourceLabel}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums text-rose-700 dark:text-rose-300">
                        {new Date(row.at).toLocaleDateString()}
                      </span>
                      {canPracticeMiss && (
                        <button
                          type="button"
                          onClick={() => onPracticeMiss(matchedWord, row.typeId)}
                          className="min-h-8 rounded-md border border-rose-200 bg-white px-2 py-1 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 dark:border-rose-800 dark:bg-stone-950 dark:text-rose-200 dark:hover:bg-rose-950/50"
                        >
                          {practiceCategoryForType(row.typeId) ? 'Practice' : 'Guide'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="mt-3 rounded-xl border border-dashed border-stone-300 px-4 py-6 text-center text-sm text-stone-600 dark:border-stone-700 dark:text-stone-400">
              No recent misses yet.
            </div>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
              Practice topics
            </div>
            <h3 className="mt-1 text-lg font-semibold text-stone-950 dark:text-stone-50">
              Lifetime strength by topic
            </h3>
            <p className="mt-0.5 text-xs text-stone-600 dark:text-stone-400">
              Lifetime accuracy per topic. Current recency strength meters stay in Practice.
            </p>
          </div>
          <div className="text-xs text-stone-600 dark:text-stone-400">
            Tap a topic to practice it
          </div>
        </div>
        {visiblePracticeTopics.length > 0 ? (
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {visiblePracticeTopics.map((topic) => {
              const accuracy = accuracyForTotals(topic.totals);
              return (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => onPracticeTopic?.(topic.id)}
                  className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-3 text-left transition hover:border-indigo-300 hover:bg-indigo-50 dark:border-stone-800 dark:bg-stone-950 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/30"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-sm font-semibold text-stone-800 dark:text-stone-100">
                      {topic.label}
                    </span>
                    <span className="shrink-0 text-xs font-semibold tabular-nums text-stone-700 dark:text-stone-300">
                      {topic.totals.attempted ? `${accuracy}%` : 'New'}
                    </span>
                  </div>
                  <div className="mt-1 text-xs tabular-nums text-stone-600 dark:text-stone-400">
                    {topic.totals.correct} right / {attemptCount(topic.totals.attempted)}
                    {topic.totals.attempted > 0 && topic.totals.attempted < 3
                      ? ` · ${evidenceLabelForTotals(topic.totals)}`
                      : ''}
                    {topic.trend == null
                      ? ''
                      : ` · ${topic.trend >= 0 ? '+' : ''}${topic.trend} points recently`}
                  </div>
                  <div
                    role="meter"
                    aria-label={topic.label}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={topic.totals.attempted ? accuracy : 0}
                    className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"
                  >
                    <span
                      className="block h-full rounded-full bg-indigo-500 dark:bg-indigo-400"
                      style={{ width: `${topic.totals.attempted ? accuracy : 0}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-dashed border-stone-300 px-4 py-6 text-center dark:border-stone-700">
            <div className="text-sm font-semibold text-stone-800 dark:text-stone-100">
              Topic breakdown fills in after your first answer.
            </div>
            <div className="mt-1 text-xs text-stone-600 dark:text-stone-400">
              Answer a few cards in Practice to compare accuracy across topics, or browse all topics
              now.
            </div>
            <button
              type="button"
              onClick={() => setShowUnstartedTopics(true)}
              className="mt-3 min-h-9 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 transition hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-200 dark:hover:bg-stone-800"
            >
              Show all {practiceTopicRows.length} Practice topics
            </button>
          </div>
        )}

        {guideOnlyTopicRows.length > 0 && (stats.lifetime.attempted > 0 || showUnstartedTopics) && (
          <div className="mt-5 border-t border-stone-200 pt-4 dark:border-stone-800">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-400">
                Guide &amp; extra forms
              </h4>
              <span className="text-xs text-stone-600 dark:text-stone-400">
                Opens step-by-step in Guide
              </span>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {guideOnlyTopicRows.map((topic) => {
                const accuracy = accuracyForTotals(topic.totals);
                const clickable = !!onGuideTopic;
                const Tag = clickable ? 'button' : 'div';
                return (
                  <Tag
                    key={topic.id}
                    {...(clickable ? { type: 'button', onClick: () => onGuideTopic(topic) } : {})}
                    className={`rounded-xl border border-stone-200 bg-stone-50 px-3 py-3 text-left dark:border-stone-800 dark:bg-stone-950 ${
                      clickable
                        ? 'transition hover:border-indigo-300 hover:bg-indigo-50 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/30'
                        : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-sm font-semibold text-stone-800 dark:text-stone-100">
                        {topic.label}
                      </span>
                      <span className="shrink-0 text-xs font-semibold tabular-nums text-stone-600 dark:text-stone-400">
                        {topic.totals.attempted ? `${accuracy}%` : 'Guide'}
                      </span>
                    </div>
                    <div className="mt-1 text-xs tabular-nums text-stone-600 dark:text-stone-400">
                      {topic.totals.correct} right / {attemptCount(topic.totals.attempted)}
                      {topic.totals.attempted > 0 && topic.totals.attempted < 3
                        ? ` · ${evidenceLabelForTotals(topic.totals)}`
                        : ''}
                    </div>
                  </Tag>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </section>
  );
}

export default function StatsView() {
  const { state, allWords, practiceFormGroup, practiceWord, openGuideForRule, setTab, hydrated } =
    useApp();

  if (!hydrated) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-400">
        Loading Stats...
      </div>
    );
  }

  return (
    <StatsDashboard
      state={state}
      allWords={allWords}
      onPracticeTopic={(familyId) => practiceFormGroup({ familyId })}
      onGuideTopic={(topic) =>
        openGuideForRule?.(null, topic.typeIds?.[0], {
          source: 'stats',
          typeLabel: topic.label,
        })
      }
      onPracticeMiss={(word, typeId) => {
        if (practiceCategoryForType(typeId)) {
          practiceWord?.(word, typeId, { source: 'stats' });
        } else {
          openGuideForRule?.(word, typeId, { source: 'stats' });
        }
      }}
      onContinuePractice={() => setTab('practice')}
    />
  );
}
