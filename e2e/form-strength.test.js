import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { DEFAULT_PREFS, STORAGE_KEY } from '../src/data/defaults.js';
import { PRACTICE_CATEGORIES } from '../src/data/practiceTaxonomy.js';
const selectionModule = '../src/utils/practiceSelection.js';
const { practiceSelectionForTypeIds } = await import(selectionModule);

const TYPES = ['plain-past', 'plain-negative', 'te-form'];

async function seedPractice(page, types = TYPES, overrides = {}) {
  await page.addInitScript(
    ({ key, selection, types, prefs }) => {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(
        key,
        JSON.stringify({
          state: { schemaVersion: 4, cards: {}, enabledTypes: types, practiceSelection: selection },
          customVerbs: [],
          customAdjectives: [],
          wordLists: [{ id: 'meter-word', name: 'Meter word', wordKeys: ['ichidan:食べる'] }],
          practicePrefs: {
            ...prefs,
            wordListIds: ['meter-word'],
            kanaAssist: 'off',
            autoAdvanceCorrect: false,
            autoAdvanceCorrectUserSet: true,
            autoAiExplainErrors: false,
          },
        }),
      );
      if (prefs.reviewStyle === 'reading') {
        const word = { dict: '食べる', reading: 'たべる', group: 'ichidan', meaning: 'to eat' };
        sessionStorage.setItem(
          'jp-study-current',
          JSON.stringify({
            ...word,
            word,
            type: 'dictionary',
            sourceType: types[0],
            selectionOrigin: 'new',
          }),
        );
      }
    },
    {
      key: STORAGE_KEY,
      selection: practiceSelectionForTypeIds(types),
      types,
      prefs: { ...DEFAULT_PREFS, ...overrides },
    },
  );
  await page.goto('./');
  await expect(page.getByRole('complementary', { name: 'Form strength' })).toBeVisible();
}

test('category meters rise and fall, survive reload, and stay visible when unchecked', async ({
  page,
}) => {
  await seedPractice(page, ['potential']);
  const panel = page.getByRole('complementary', { name: 'Form strength' });
  await expect(panel.getByRole('meter')).toHaveCount(9);
  await expect(panel.getByRole('checkbox', { checked: true })).toHaveCount(1);
  const strengthUpdate = panel.getByRole('status', { name: 'Strength update' });
  const meter = panel.getByRole('meter', { name: 'Potential', exact: true });
  const before = Number(await meter.getAttribute('aria-valuenow'));
  await page.getByPlaceholder('Type romaji or kana...').fill('たべられる');
  await page.getByRole('button', { name: 'Check (Enter)' }).click();
  await expect(strengthUpdate).toContainText('increased');
  const raised = Number(await meter.getAttribute('aria-valuenow'));
  expect(raised).toBeGreaterThan(before);
  await page.reload();
  await expect(meter).toHaveAttribute('aria-valuenow', String(raised));
  await page.getByPlaceholder('Type romaji or kana...').fill('zzz');
  await page.getByRole('button', { name: 'Check (Enter)' }).click();
  await expect(strengthUpdate).toContainText('decreased');
  const lower = Number(await meter.getAttribute('aria-valuenow'));
  expect(lower).toBeLessThan(raised);
  await page.getByRole('button', { name: 'Next card', exact: true }).click();
  const potential = panel.getByRole('checkbox', { name: 'Potential', exact: true });
  await panel.getByRole('checkbox', { name: 'Verb basics', exact: true }).check();
  await potential.uncheck();
  await expect(meter).toHaveAttribute('aria-valuenow', String(lower));
});

test('removing the current reading category replaces the card without recording an answer', async ({
  page,
}) => {
  await seedPractice(page, ['plain-past', 'te-form'], { reviewStyle: 'reading' });
  const panel = page.getByRole('complementary', { name: 'Form strength' });
  await expect(panel.locator('[aria-current="true"]')).toHaveAttribute(
    'data-practice-category',
    'core-forms',
  );
  await panel.getByRole('checkbox', { name: 'Verb basics', exact: true }).uncheck();
  await expect(panel.getByRole('checkbox', { checked: true })).toHaveCount(1);
  await expect(panel.locator('[aria-current="true"]')).toHaveAttribute(
    'data-practice-category',
    'te-form',
  );
  await expect(page.getByPlaceholder('Type dictionary form...')).toBeVisible();
  expect(
    await page.evaluate(
      (key) =>
        JSON.parse(localStorage.getItem(key) || 'null')?.state.practiceStats?.lifetime?.attempted ||
        0,
      STORAGE_KEY,
    ),
  ).toBe(0);
});

test('category controls recover Practice when no eligible cards remain', async ({ page }) => {
  await seedPractice(page, ['plain-past']);
  const basics = page.getByRole('checkbox', { name: 'Verb basics', exact: true });
  await page.getByRole('checkbox', { name: 'Adjectives', exact: true }).check();
  await basics.focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('No cards available', { exact: true })).toBeVisible();
  await expect(basics).toBeFocused();
  await expect(basics).not.toBeChecked();
  await page.keyboard.press('Space');
  await expect(page.getByRole('textbox', { name: 'Answer', exact: true })).toBeVisible();
  await expect(basics).toBeFocused();
  await expect(basics).toBeChecked();
});

async function expectCenteredAnswerAboveFormStrength(page) {
  const exercise = await page.getByRole('region', { name: 'Practice exercise' }).boundingBox();
  const panel = await page.getByRole('complementary', { name: 'Form strength' }).boundingBox();
  const input = await page.getByPlaceholder('Type romaji or kana...').boundingBox();
  const viewportWidth = await page.evaluate(() => document.documentElement.clientWidth);
  if (!exercise || !panel || !input) throw new Error('Practice layout boxes are missing');
  expect(panel.y).toBeGreaterThan(exercise.y + exercise.height);
  expect(input.x + input.width / 2).toBeCloseTo(viewportWidth / 2, 0);
}

test('desktop practice centers the answer above the accessible form meters', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedPractice(page);
  await expectCenteredAnswerAboveFormStrength(page);
  const axe = await new AxeBuilder({ page }).include('aside[aria-label="Form strength"]').analyze();
  expect(axe.violations).toEqual([]);
  await page.screenshot({ path: 'tmp/form-strength-desktop.png', fullPage: true });
});

test('the 320px form list scrolls vertically and keeps answer actions reachable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await seedPractice(
    page,
    PRACTICE_CATEGORIES.flatMap((category) => category.typeIds),
  );
  const panel = page.getByRole('complementary', { name: 'Form strength' });
  const list = page.getByRole('group', { name: 'Practice categories' });
  expect(await panel.getByRole('meter').count()).toBe(9);
  expect(await list.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  expect(await list.evaluate((element) => element.scrollWidth)).toBe(
    await list.evaluate((element) => element.clientWidth),
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await expectCenteredAnswerAboveFormStrength(page);
  const input = page.getByPlaceholder('Type romaji or kana...');
  await input.scrollIntoViewIfNeeded();
  await input.focus();
  await page.getByRole('button', { name: 'Hint', exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: 'Check (Enter)' })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Skip', exact: true })).toBeInViewport();
  await page.screenshot({ path: 'tmp/form-strength-mobile.png', fullPage: true });
});
