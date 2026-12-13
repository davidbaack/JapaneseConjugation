import { test, expect } from '@playwright/test';
import { DEFAULT_PREFS, STORAGE_KEY } from '../src/data/defaults.js';

const storageModule = '../src/utils/storage.js';
const selectionModule = '../src/utils/practiceSelection.js';
const [{ defaultState }, { practiceSelectionForTypeIds }] = await Promise.all([
  import(storageModule),
  import(selectionModule),
]);

async function seedPractice(page) {
  const state = defaultState();
  state.practiceSelection = practiceSelectionForTypeIds(['plain-past', 'te-form']);
  state.enabledTypes = ['plain-past', 'te-form'];
  await page.addInitScript(
    ({ key, state, prefs }) => {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(
        key,
        JSON.stringify({
          state,
          customVerbs: [],
          customAdjectives: [],
          wordLists: [],
          practicePrefs: prefs,
        }),
      );
      sessionStorage.clear();
      const word = { dict: '見る', reading: 'みる', meaning: 'to see', group: 'ichidan' };
      sessionStorage.setItem(
        'jp-study-current',
        JSON.stringify({ ...word, word, type: 'plain-past', selectionOrigin: 'new' }),
      );
    },
    {
      key: STORAGE_KEY,
      state,
      prefs: {
        ...DEFAULT_PREFS,
        kanaAssist: 'off',
        autoAdvanceCorrect: false,
        autoAdvanceCorrectUserSet: true,
        autoAiExplainErrors: false,
      },
    },
  );
  await page.goto('./');
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(2);
}

async function savedCategories(page) {
  return page.evaluate(
    (key) =>
      JSON.parse(localStorage.getItem(key) || 'null')?.state.practiceSelection.selectedCategoryIds,
    STORAGE_KEY,
  );
}

async function activeCard(page) {
  return page.evaluate(() => JSON.parse(sessionStorage.getItem('jp-study-current') || 'null'));
}

test('category edits retain eligible cards, replace ineligible cards, and persist without recording attempts', async ({
  page,
}) => {
  await seedPractice(page);
  const answer = page.getByRole('textbox', { name: 'Answer', exact: true });
  await answer.fill('m');
  await page.getByRole('checkbox', { name: 'Potential', exact: true }).check();
  await expect.poll(() => savedCategories(page)).toEqual(['core-forms', 'te-form', 'potential']);
  await expect(answer).toHaveValue('m');
  expect(await activeCard(page)).toMatchObject({ dict: '見る', type: 'plain-past' });
  await page.reload();
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(3);
  expect(await activeCard(page)).toMatchObject({ dict: '見る', type: 'plain-past' });
  const plainPast = page.getByRole('checkbox', { name: 'Verb basics', exact: true });
  await plainPast.focus();
  await page.keyboard.press('Space');
  await expect.poll(() => savedCategories(page)).toEqual(['te-form', 'potential']);
  await expect.poll(async () => (await activeCard(page))?.type).not.toBe('plain-past');
  await expect(answer).toHaveValue('');
  await expect(plainPast).toBeFocused();
  await page.getByRole('checkbox', { name: 'Potential', exact: true }).uncheck();
  await expect.poll(() => savedCategories(page)).toEqual(['te-form']);
  await page.getByRole('checkbox', { name: 'Te-form & requests', exact: true }).click();
  await expect(
    page.getByRole('checkbox', { name: 'Te-form & requests', exact: true }),
  ).toBeChecked();
  await expect(
    page.getByText(
      'Keep at least one category selected. Choose another category before removing this one.',
    ),
  ).toBeVisible();
  expect(
    await page.evaluate(
      (key) =>
        JSON.parse(localStorage.getItem(key) || 'null')?.state.practiceStats.lifetime.attempted,
      STORAGE_KEY,
    ),
  ).toBe(0);
});

for (const width of [320, 1280]) {
  test(`all nine category choices fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seedPractice(page);
    await expect(page.getByRole('checkbox', { name: 'Potential', exact: true })).not.toBeChecked();
    await expect(
      page.getByRole('complementary', { name: 'Form strength' }).getByRole('checkbox'),
    ).toHaveCount(9);
    await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(2);
    expect(await savedCategories(page)).toEqual(['core-forms', 'te-form']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
