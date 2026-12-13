import { describe, expect, it } from 'vitest';
import { ALL_CARD_TYPES } from '../data/conjugationTypes.js';
import { PRACTICE_CATEGORIES } from '../data/practiceTaxonomy.js';
import {
  defaultPracticeSelection,
  effectiveTypeIdsForPracticeSelection,
  mergePracticeSelections,
  normalizePracticeSelection,
  practiceSelectionForCategory,
  practiceSelectionForTypeIds,
  togglePracticeCategorySelection,
} from '../utils/practiceSelection.js';

const bases = PRACTICE_CATEGORIES[0].typeIds;
const enabled = effectiveTypeIdsForPracticeSelection;

describe('Practice category selection', () => {
  it('offers nine disjoint groups of supported, curated targets', () => {
    const types = PRACTICE_CATEGORIES.flatMap(({ typeIds }) => typeIds);
    expect(PRACTICE_CATEGORIES).toHaveLength(9);
    expect(types).toHaveLength(new Set(types).size);
    expect(ALL_CARD_TYPES.map(({ id }) => id)).toEqual(expect.arrayContaining(types));
    expect(types).toEqual(
      expect.arrayContaining(['connecting-nagara', 'connecting-tari', 'causative-passive']),
    );
    expect(types).not.toEqual(expect.arrayContaining(['causative-passive-polite-past']));
    expect(types).not.toContain('honorific');
  });

  it('starts everyone at Verb basics and keeps later category choices', () => {
    const legacy = {
      version: 2,
      selectedCategoryIds: ['te-form'],
      selectedTypeIdsByCategory: { 'te-form': ['te-form'] },
    };
    expect(enabled(defaultPracticeSelection())).toEqual(bases);
    expect(normalizePracticeSelection(legacy)).toEqual(defaultPracticeSelection());
    const changed = practiceSelectionForCategory('te-form');
    expect(normalizePracticeSelection(changed)).toEqual(changed);
    expect(mergePracticeSelections(legacy, changed)).toEqual(changed);
    expect(mergePracticeSelections(changed, legacy)).toEqual(changed);
  });

  it('selects full categories from targeted forms and ignores unsupported forms', () => {
    const selection = practiceSelectionForTypeIds(['plain-past', 'potential', 'honorific']);
    expect(enabled(selection)).toEqual([...bases, 'potential']);
    expect(practiceSelectionForTypeIds(['humble'], selection)).toEqual(selection);
  });

  it('toggles a whole category and guards the final checked category', () => {
    const first = togglePracticeCategorySelection(defaultPracticeSelection(), 'te-form');
    expect(first.selectedCategoryIds).toEqual(['core-forms', 'te-form']);
    const second = togglePracticeCategorySelection(first, 'core-forms');
    expect(second.selectedCategoryIds).toEqual(['te-form']);
    expect(togglePracticeCategorySelection(second, 'te-form')).toEqual(second);
  });

  it('merges concurrent saved category selections in list order', () => {
    const first = practiceSelectionForCategory('potential');
    const second = practiceSelectionForCategory('core-forms');
    expect(mergePracticeSelections(first, second)).toEqual(mergePracticeSelections(second, first));
    expect(enabled(mergePracticeSelections(first, second))).toEqual([...bases, 'potential']);
  });
});
