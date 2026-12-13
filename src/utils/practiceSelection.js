import { FORM_GROUPS } from '../data/conjugationTypes.js';
import {
  DEFAULT_PRACTICE_CATEGORY_ID,
  PRACTICE_CATEGORIES,
  PRACTICE_CATEGORY_BY_ID,
  practiceCategoryForType,
} from '../data/practiceTaxonomy.js';

const PRACTICE_SELECTION_VERSION = 3;
const TOPIC_BY_ID = new Map(FORM_GROUPS.map((topic) => [topic.id, topic]));
const TOPIC_BY_TYPE = new Map(
  FORM_GROUPS.flatMap((topic) => topic.typeIds.map((typeId) => [typeId, topic])),
);

function selectionForCategoryIds(categoryIds) {
  const selected = new Set(categoryIds);
  const selectedCategoryIds = PRACTICE_CATEGORIES.filter(({ id }) => selected.has(id)).map(
    ({ id }) => id,
  );
  return {
    version: PRACTICE_SELECTION_VERSION,
    selectedCategoryIds: selectedCategoryIds.length
      ? selectedCategoryIds
      : [DEFAULT_PRACTICE_CATEGORY_ID],
  };
}

function isCategorySelection(selection) {
  return (
    selection?.version === PRACTICE_SELECTION_VERSION &&
    Array.isArray(selection.selectedCategoryIds)
  );
}

export function defaultPracticeSelection() {
  return selectionForCategoryIds([DEFAULT_PRACTICE_CATEGORY_ID]);
}

export function normalizePracticeSelection(selection) {
  // Old saved exact-form choices start at Verb basics. Progress lives separately.
  return isCategorySelection(selection)
    ? selectionForCategoryIds(selection.selectedCategoryIds)
    : defaultPracticeSelection();
}

export function effectiveTypeIdsForPracticeSelection(selection) {
  return normalizePracticeSelection(selection).selectedCategoryIds.flatMap(
    (id) => PRACTICE_CATEGORY_BY_ID.get(id).typeIds,
  );
}

export function togglePracticeCategorySelection(selection, categoryId) {
  const normalized = normalizePracticeSelection(selection);
  if (!PRACTICE_CATEGORY_BY_ID.has(categoryId)) return normalized;
  const selected = normalized.selectedCategoryIds;
  if (!selected.includes(categoryId)) return selectionForCategoryIds([...selected, categoryId]);
  return selected.length === 1
    ? normalized
    : selectionForCategoryIds(selected.filter((id) => id !== categoryId));
}

export function practiceSelectionForCategory(categoryId) {
  return selectionForCategoryIds([categoryId]);
}

export function practiceSelectionForTypeIds(typeIds, selection = null) {
  const categoryIds = typeIds.map((typeId) => practiceCategoryForType(typeId)?.id).filter(Boolean);
  return categoryIds.length
    ? selectionForCategoryIds(categoryIds)
    : normalizePracticeSelection(selection);
}

export function practiceSelectionForTopic(topicId, selection = null) {
  return practiceSelectionForTypeIds(TOPIC_BY_ID.get(topicId)?.typeIds || [], selection);
}

export function updateStatePracticeSelection(state, nextSelection) {
  const practiceSelection = normalizePracticeSelection(nextSelection);
  return {
    ...state,
    practiceSelection,
    enabledTypes: effectiveTypeIdsForPracticeSelection(practiceSelection),
  };
}

export function mergePracticeSelections(local, cloud) {
  // A stale exact-form snapshot cannot reintroduce the default into a saved mix.
  if (!isCategorySelection(local)) return normalizePracticeSelection(cloud);
  if (!isCategorySelection(cloud)) return normalizePracticeSelection(local);
  return selectionForCategoryIds([...local.selectedCategoryIds, ...cloud.selectedCategoryIds]);
}

export function topicForPracticeType(typeId) {
  return TOPIC_BY_TYPE.get(typeId) || null;
}
