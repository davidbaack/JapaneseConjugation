import React, { useId } from 'react';
import { normalizePracticeSelection } from '../../utils/practiceSelection.js';

function changeLabel(delta) {
  const amount = Math.abs(delta);
  return `${delta > 0 ? '+' : '−'}${amount < 0.1 ? '<0.1' : Number(amount.toFixed(1))}`;
}

function FormStrengthPanel({
  rows,
  selection,
  currentCategoryId,
  onToggleCategory,
  onSkipToExercise,
  statusMessage = '',
  feedback = null,
}) {
  const id = useId();
  const selected = normalizePracticeSelection(selection).selectedCategoryIds;
  const changed = feedback && rows.find((row) => row.categoryId === feedback.categoryId);
  const delta = feedback ? feedback.afterScore - feedback.beforeScore : 0;
  const announcement = changed
    ? `${changed.label} strength ${delta > 0 ? 'increased' : delta < 0 ? 'decreased' : 'is'} to ${Math.round(feedback.afterScore)} out of 100.`
    : '';

  return (
    <aside
      aria-label="Form strength"
      className="min-w-0 rounded-2xl border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-900 lg:sticky lg:top-4 lg:col-start-2 lg:row-start-1"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-xs font-semibold text-stone-800 dark:text-stone-100">Form strength</h2>
        <span className="text-[11px] tabular-nums text-stone-600 dark:text-stone-400">
          {selected.length} selected
        </span>
      </div>
      <p
        id={`${id}-help`}
        className="mt-1 text-[11px] leading-snug text-stone-600 dark:text-stone-400"
      >
        New forms start at 50. Lower strength gets more practice.
      </p>
      {onSkipToExercise ? (
        <button
          type="button"
          onClick={onSkipToExercise}
          className="sr-only rounded px-2 py-1 text-xs font-semibold text-indigo-700 focus:not-sr-only focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-indigo-300"
        >
          Skip to exercise
        </button>
      ) : null}
      <div
        role="group"
        aria-label="Practice categories"
        aria-describedby={`${id}-help`}
        className="mt-2 flex max-h-40 min-w-0 flex-col gap-1.5 overflow-y-auto rounded-lg p-0.5 [scrollbar-width:thin] lg:max-h-[68vh]"
      >
        {rows.map((row) => {
          const active = row.categoryId === currentCategoryId;
          const checked = selected.includes(row.categoryId);
          const changedHere = feedback?.categoryId === row.categoryId;
          const labelId = `${id}-${row.categoryId}`;
          const rowSurfaceClass = active
            ? 'border-indigo-300 bg-indigo-50 dark:border-indigo-700 dark:bg-indigo-950/40'
            : checked
              ? 'border-stone-300 bg-white hover:border-stone-400 dark:border-stone-700 dark:bg-stone-950/70 dark:hover:border-stone-500'
              : 'border-stone-200 bg-stone-50/70 hover:border-stone-300 dark:border-stone-800 dark:bg-stone-950/40 dark:hover:border-stone-700';
          return (
            <label
              key={row.categoryId}
              aria-current={active ? 'true' : undefined}
              data-practice-category={row.categoryId}
              className={`flex shrink-0 cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2 transition-[border-color] focus-within:outline-2 focus-within:outline-inset focus-within:outline-indigo-500 ${rowSurfaceClass}`}
            >
              <input
                type="checkbox"
                checked={checked}
                aria-labelledby={labelId}
                onChange={() => onToggleCategory(row.categoryId)}
                className="mt-0.5 size-4 shrink-0 accent-indigo-600 dark:accent-indigo-400"
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-start justify-between gap-1">
                  <span
                    id={labelId}
                    className="text-xs font-semibold leading-4 text-stone-800 dark:text-stone-100"
                  >
                    {row.label}
                  </span>
                  {active ? (
                    <span className="shrink-0 rounded bg-indigo-100 px-1 py-0.2 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-200">
                      Now
                    </span>
                  ) : null}
                </span>
                {row.summary ? (
                  <span className="mt-0.5 block truncate text-[11px] text-stone-600 dark:text-stone-400">
                    {row.summary}
                  </span>
                ) : null}
                <span
                  role="meter"
                  aria-labelledby={labelId}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Number(row.score.toFixed(1))}
                  aria-valuetext={`${Math.round(row.score)} out of 100${row.attempted < 3 ? `, ${row.statusLabel}` : ''}`}
                  className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700"
                >
                  <span
                    className={`block h-full rounded-full motion-safe:transition-[width] motion-safe:duration-500 ${
                      !row.attempted
                        ? 'bg-stone-400 dark:bg-stone-500'
                        : 'bg-indigo-500 dark:bg-indigo-400'
                    }`}
                    style={{ width: `${row.score}%` }}
                  />
                </span>
                <span className="mt-1 flex items-baseline justify-between gap-1 text-[11px] tabular-nums">
                  <span className="text-stone-600 dark:text-stone-400">
                    {row.attempted < 3 ? row.statusLabel : `${row.attempted} attempts`}
                  </span>
                  <span className="whitespace-nowrap font-semibold text-stone-700 dark:text-stone-200">
                    {changedHere && delta !== 0 ? (
                      <span
                        aria-hidden="true"
                        className={`mr-1 ${delta > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}
                      >
                        {changeLabel(delta)}
                      </span>
                    ) : null}
                    {Math.round(row.score)}
                  </span>
                </span>
              </span>
            </label>
          );
        })}
      </div>
      <p
        role="status"
        aria-label="Practice selection update"
        className={statusMessage ? 'mt-2 text-xs text-indigo-700 dark:text-indigo-300' : 'sr-only'}
      >
        {statusMessage}
      </p>
      <span role="status" aria-label="Strength update" className="sr-only">
        {announcement}
      </span>
    </aside>
  );
}

export default React.memo(FormStrengthPanel);
