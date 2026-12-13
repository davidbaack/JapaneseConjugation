import React, { useId, useMemo, useRef, useState } from 'react';
import {
  PRACTICE_FORM_CHOICE_BY_ID,
  PRACTICE_FORM_SECTIONS,
} from '../../data/practiceFormChoices.js';
import { surfaceFormFor, typePreviewValues } from '../../utils/conjugator.js';
import { effectiveTypeIdsForPracticeSelection } from '../../utils/practiceSelection.js';

const sectionNames = new Map(
  PRACTICE_FORM_SECTIONS.flatMap(({ label, typeIds }) => typeIds.map((id) => [id, label])),
);
const searchTextByType = new Map();

function searchText(typeId) {
  if (!searchTextByType.has(typeId)) {
    const form = PRACTICE_FORM_CHOICE_BY_ID.get(typeId);
    const examples = typePreviewValues(typeId).flatMap(({ item, answer }) => [
      item.dict,
      surfaceFormFor(item, typeId),
      answer,
    ]);
    searchTextByType.set(
      typeId,
      [form.label, form.choiceLabel, form.meaning, form.sub, sectionNames.get(typeId), ...examples]
        .join(' ')
        .toLocaleLowerCase(),
    );
  }
  return searchTextByType.get(typeId);
}

function changeLabel(delta) {
  const amount = Math.abs(delta);
  return `${delta > 0 ? '+' : '−'}${amount < 0.1 ? '<0.1' : Number(amount.toFixed(1))}`;
}

function FormStrengthPanel({
  rows,
  selection,
  currentTypeId,
  onToggleType,
  onSkipToExercise,
  statusMessage = '',
  feedback = null,
}) {
  const id = useId();
  const listRef = useRef(null);
  const [query, setQuery] = useState('');
  const selected = useMemo(
    () => new Set(effectiveTypeIdsForPracticeSelection(selection)),
    [selection],
  );
  const visibleRows = useMemo(() => {
    const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return terms.length
      ? rows.filter(({ typeId }) => terms.every((term) => searchText(typeId).includes(term)))
      : rows;
  }, [query, rows]);
  const changed = feedback && rows.find((row) => row.typeId === feedback.typeId);
  const delta = feedback ? feedback.afterScore - feedback.beforeScore : 0;
  const announcement = changed
    ? `${changed.label} strength ${delta > 0 ? 'increased' : delta < 0 ? 'decreased' : 'is'} to ${Math.round(feedback.afterScore)} out of 100.`
    : '';

  return (
    <aside
      aria-label="Form strength"
      className="min-w-0 rounded-2xl border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-900 xl:sticky xl:top-4 xl:col-start-2 xl:row-start-1"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-xs font-semibold text-stone-800 dark:text-stone-100">Form strength</h2>
        <span className="text-[10px] tabular-nums text-stone-600 dark:text-stone-400">
          {selected.size} selected
        </span>
      </div>
      <p id={`${id}-help`} className="mt-1 text-[10px] text-stone-600 dark:text-stone-400">
        New forms start at 50 out of 100. Selected forms with lower strength get more practice.
      </p>
      <input
        aria-label="Find a form"
        type="search"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          listRef.current.scrollTop = 0;
        }}
        placeholder="Find a form"
        className="mt-2 block min-h-9 w-full min-w-0 rounded-lg border border-stone-300 bg-white px-2.5 text-base text-stone-900 placeholder:text-stone-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 dark:border-stone-600 dark:bg-stone-950 dark:text-stone-100 dark:placeholder:text-stone-400 xl:text-xs"
      />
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
        ref={listRef}
        role="group"
        aria-label="Practice forms"
        aria-describedby={`${id}-help`}
        className="mt-2 flex max-h-32 min-w-0 flex-col gap-1.5 overflow-y-auto rounded-lg p-0.5 [scrollbar-width:thin] xl:max-h-[65vh]"
      >
        {visibleRows.map((row) => {
          const active = row.typeId === currentTypeId;
          const checked = selected.has(row.typeId);
          const changedHere = feedback?.typeId === row.typeId;
          const labelId = `${id}-${row.typeId}`;
          return (
            <label
              key={row.typeId}
              aria-current={active ? 'true' : undefined}
              data-form-type={row.typeId}
              className={`flex shrink-0 cursor-pointer items-start gap-2.5 rounded-lg border px-2 py-1.5 focus-within:outline-2 focus-within:outline-inset focus-within:outline-indigo-500 ${
                active
                  ? 'border-indigo-300 bg-indigo-50 dark:border-indigo-700 dark:bg-indigo-950/40'
                  : 'border-stone-200 bg-stone-50 hover:border-stone-400 dark:border-stone-800 dark:bg-stone-950/45 dark:hover:border-stone-600'
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                aria-labelledby={labelId}
                onChange={() => onToggleType(row.typeId)}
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
                    <span className="shrink-0 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                      Now
                    </span>
                  ) : null}
                </span>
                <span
                  role="meter"
                  aria-labelledby={labelId}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Number(row.score.toFixed(1))}
                  aria-valuetext={`${Math.round(row.score)} out of 100${row.attempted < 3 ? `, ${row.statusLabel}` : ''}`}
                  className="mt-1 block h-1 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700"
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
                <span className="mt-0.5 flex items-baseline justify-between gap-1 text-[10px] tabular-nums">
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
        {!visibleRows.length ? (
          <p role="status" className="p-2 text-xs text-stone-600 dark:text-stone-400">
            No forms found. Try another name, meaning, or Japanese example.
          </p>
        ) : null}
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
