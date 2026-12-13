import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { DEFAULT_PREFS, STORAGE_KEY } from '../src/data/defaults.js';
import { ALL_CARD_TYPES } from '../src/data/conjugationTypes.js';
const selectionModule = '../src/utils/practiceSelection.js';
const { practiceSelectionForTypeIds } = await import(selectionModule);

const TYPES = ['plain-past', 'plain-negative', 'te-form'];
const ANSWERS = { 'plain-past': 'たべた', 'plain-negative': 'たべない', 'te-form': 'たべて' };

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

test('saved exact-form meters rise and fall, survive reload, and follow exact selection', async ({
  page,
}) => {
  await seedPractice(page);
  const panel = page.getByRole('complementary', { name: 'Form strength' });
  await expect(panel.getByRole('meter')).toHaveCount(ALL_CARD_TYPES.length);
  await expect(panel.getByRole('checkbox', { checked: true })).toHaveCount(3);
  const strengthUpdate = panel.getByRole('status', { name: 'Strength update' });
  const current = panel.locator('[aria-current="true"]');
  const type = await current.getAttribute('data-form-type');
  const meter = current.getByRole('meter');
  const before = Number(await meter.getAttribute('aria-valuenow'));
  await page.getByPlaceholder('Type romaji or kana...').fill(ANSWERS[type]);
  await page.getByRole('button', { name: 'Check (Enter)' }).click();
  await expect(strengthUpdate).toContainText('increased');
  const raised = Number(await meter.getAttribute('aria-valuenow'));
  expect(raised).toBeGreaterThan(before);
  await page.reload();
  const savedMeter = panel.locator(`[data-form-type="${type}"]`).getByRole('meter');
  await expect(savedMeter).toHaveAttribute('aria-valuenow', String(raised));
  await page.getByPlaceholder('Type romaji or kana...').fill('zzz');
  await page.getByRole('button', { name: 'Check (Enter)' }).click();
  await expect(strengthUpdate).toContainText('decreased');
  expect(Number(await savedMeter.getAttribute('aria-valuenow'))).toBeLessThan(raised);
  await page.getByRole('button', { name: 'Next card', exact: true }).click();
  await expect(strengthUpdate).toBeEmpty();
  const negative = panel.getByRole('checkbox', { name: 'Plain Negative', exact: true });
  await negative.uncheck();
  await page.getByRole('checkbox', { name: 'Te-form', exact: true }).uncheck();
  await expect(panel.getByRole('checkbox', { checked: true })).toHaveCount(1);
  await expect(panel.getByRole('meter')).toHaveCount(ALL_CARD_TYPES.length);
  await negative.check();
  await page.getByRole('checkbox', { name: 'Te-form', exact: true }).check();
  await expect(panel.getByRole('checkbox', { checked: true })).toHaveCount(3);
  expect(Number(await savedMeter.getAttribute('aria-valuenow'))).toBeLessThan(raised);
});

test('removing the current reading source replaces it without recording an answer', async ({
  page,
}) => {
  await seedPractice(page, ['plain-past', 'plain-negative'], { reviewStyle: 'reading' });
  const panel = page.getByRole('complementary', { name: 'Form strength' });
  await expect(panel.locator('[aria-current="true"]')).toHaveAttribute(
    'data-form-type',
    'plain-past',
  );
  await panel.getByRole('checkbox', { name: 'Plain Past', exact: true }).uncheck();
  await expect(panel.getByRole('checkbox', { checked: true })).toHaveCount(1);
  await expect(panel.locator('[aria-current="true"]')).toHaveAttribute(
    'data-form-type',
    'plain-negative',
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

test('the same search and form control can recover a Practice selection with no eligible cards', async ({
  page,
}) => {
  await seedPractice(page, ['plain-past']);
  const search = page.getByRole('searchbox', { name: 'Find a form' });
  const past = page.getByRole('checkbox', { name: 'Plain Past', exact: true });
  await search.fill('plain past');
  await page.getByRole('checkbox', { name: 'Adj. Plain Past', exact: true }).check();
  await past.focus();
  await page.keyboard.press('Space');

  await expect(page.getByText('No cards available', { exact: true })).toBeVisible();
  await expect(search).toHaveValue('plain past');
  await expect(past).toBeFocused();
  await expect(past).not.toBeChecked();

  await page.keyboard.press('Space');
  await expect(page.getByRole('textbox', { name: 'Answer', exact: true })).toBeVisible();
  await expect(past).toBeFocused();
  await expect(past).toBeChecked();
});

test('desktop meters stay beside the exercise and expose accessible values', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedPractice(page);
  const panel = page.getByRole('complementary', { name: 'Form strength' });
  const panelBox = await panel.boundingBox();
  const inputBox = await page.getByPlaceholder('Type romaji or kana...').boundingBox();
  if (!panelBox || !inputBox) throw new Error('The panel and answer field must have layout boxes');
  expect(panelBox.x).toBeGreaterThan(inputBox.x + inputBox.width);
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
    ALL_CARD_TYPES.map((type) => type.id),
  );
  const panel = page.getByRole('complementary', { name: 'Form strength' });
  const list = page.getByRole('group', { name: 'Practice forms' });
  expect(await panel.getByRole('meter').count()).toBeGreaterThan(100);
  expect(await list.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  expect(await list.evaluate((element) => element.scrollWidth)).toBe(
    await list.evaluate((element) => element.clientWidth),
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  const input = page.getByPlaceholder('Type romaji or kana...');
  const panelBox = await panel.boundingBox();
  const inputBox = await input.boundingBox();
  if (!panelBox || !inputBox) throw new Error('The panel and answer field must have layout boxes');
  expect(panelBox.y + panelBox.height).toBeLessThan(inputBox.y);
  await input.scrollIntoViewIfNeeded();
  await input.focus();
  await page.getByRole('button', { name: 'Hint', exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: 'Check (Enter)' })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Skip', exact: true })).toBeInViewport();
  await page.screenshot({ path: 'tmp/form-strength-mobile.png', fullPage: true });
});
