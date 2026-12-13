import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';

const SURFACES = [
  { tab: 'Practice', anchor: 'Form strength' },
  { tab: 'Guide', anchor: 'Build the conjugation step by step.' },
  { tab: 'Stats', anchor: 'Lifetime strength by topic' },
  { tab: 'Learn', anchor: 'Conjugation formation guide' },
  { tab: 'Drills', anchor: 'Pick a drill and start.' },
  { tab: 'Tools', anchor: 'Lookup, check, word lists, and word management.' },
  { tab: 'Settings', anchor: 'Display & audio' },
];

function seriousOrCritical(violations) {
  return violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, impact, help, nodes }) => ({
      id,
      impact,
      help,
      targets: nodes.map(({ target }) => target.join(' ')),
    }));
}

async function expectNoSeriousViolations(page, surface, include) {
  const builder = new AxeBuilder({ page });
  if (include) builder.include(include);
  const { violations } = await builder.analyze();
  expect(seriousOrCritical(violations), `${surface} accessibility violations`).toEqual([]);
}

async function seriousViolations(page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return seriousOrCritical(violations);
}

test.describe('Serious and critical accessibility checks', () => {
  test.setTimeout(60_000);
  test.skip(({ browserName }) => browserName !== 'chromium', 'axe checks run in Chromium');

  test('primary learner surfaces', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const results = {};

    for (const { tab, anchor } of SURFACES) {
      await page.locator('nav').getByRole('tab', { name: tab, exact: true }).click();
      await expect(
        page.getByText(anchor, { exact: typeof anchor === 'string' }).first(),
      ).toBeVisible();
      results[tab] = await seriousViolations(page);
    }

    expect(results).toEqual(Object.fromEntries(SURFACES.map(({ tab }) => [tab, []])));
  });

  test('answer feedback', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const answer = page.getByPlaceholder('Type romaji or kana...');
    await expect(answer).toBeVisible();
    await answer.fill('zzzz');
    await page.getByRole('button', { name: 'Check (Enter)' }).click();
    await expect(page.getByText('Not quite.').last()).toBeVisible();

    await expectNoSeriousViolations(page, 'answer feedback');
  });

  test('the form list supports keyboard selection and a shortcut to the exercise', async ({
    page,
  }) => {
    await page.goto('/');
    const form = page.getByRole('checkbox', { name: 'Potential', exact: true });
    await form.focus();
    await page.keyboard.press('Space');
    await expect(form).toBeChecked();
    await expect(page.getByText('2 selected', { exact: true })).toBeVisible();
    await page.getByRole('checkbox', { name: 'Verb basics' }).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: 'Skip to exercise' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('region', { name: 'Practice exercise' })).toBeFocused();
  });

  test('each category has a named checkbox and strength meter in both themes', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/');
    const panel = page.getByRole('complementary', { name: 'Form strength' });
    const forms = panel.getByRole('checkbox');
    await expect(forms).toHaveCount(9);
    const names = new Set();
    for (const form of await forms.all()) {
      const labelId = await form.getAttribute('aria-labelledby');
      const visibleName = await page.locator(`[id="${labelId}"]`).innerText();
      await expect(form).toHaveAccessibleName(visibleName);
      await expect(panel.getByRole('meter', { name: visibleName, exact: true })).toHaveAttribute(
        'aria-valuemin',
        '0',
      );
      names.add(visibleName);
    }
    expect(names.size).toBe(9);
    for (const dark of [false, true]) {
      await page.evaluate((enabled) => document.body.classList.toggle('theme-dark', enabled), dark);
      await expectNoSeriousViolations(
        page,
        `Practice categories / ${dark ? 'dark' : 'light'}`,
        'aside[aria-label="Form strength"]',
      );
    }
  });

  test('Check tool input', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    await page.locator('nav').getByRole('tab', { name: 'Tools', exact: true }).click();
    await page.getByRole('tab', { name: /^Check/ }).click();
    await expect(page.getByLabel('Conjugated form')).toBeVisible();

    await expectNoSeriousViolations(page, 'Check tool input', '#check-conjugation-input');
  });

  test('Tools sub-tabs and Settings data panel pass axe in both themes', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    for (const dark of [false, true]) {
      await page.evaluate((enabled) => document.body.classList.toggle('theme-dark', enabled), dark);
      const mode = dark ? 'dark' : 'light';

      await page.locator('nav').getByRole('tab', { name: 'Tools', exact: true }).click();
      for (const tool of ['Lookup', 'Check', 'Words', 'Lists', 'Custom words']) {
        await page.getByRole('tab', { name: tool, exact: true }).click();
        await expectNoSeriousViolations(page, `Tools / ${tool} / ${mode}`);
      }

      await page.locator('nav').getByRole('tab', { name: 'Settings', exact: true }).click();
      const dataSummary = page.getByText('Data & account', { exact: true });
      const details = dataSummary.locator('xpath=ancestor::details[1]');
      if (!(await details.getAttribute('open'))) {
        await dataSummary.click();
      }
      await expect(
        page.getByRole('heading', { name: 'Backup & restore', exact: true }),
      ).toBeVisible();
      await expectNoSeriousViolations(page, `Settings / ${mode}`);
    }
  });

  test('authentication dialog when cloud sync is configured', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page.locator('nav').getByRole('tab', { name: 'Settings', exact: true }).click();
    await expect(page.getByText('Display & audio', { exact: true })).toBeVisible();

    const openAuth = page.getByRole('button', { name: 'Sign In / Sign Up' });
    test.skip((await openAuth.count()) === 0, 'Cloud sync is not configured for this build');
    await openAuth.focus();
    await openAuth.click();
    await expect(page.getByRole('dialog', { name: 'Sign In to Katachiya' })).toBeVisible();

    await expectNoSeriousViolations(page, 'authentication dialog');

    const email = page.getByLabel('Email address');
    await email.fill('retained-form@example.invalid');
    await email.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Sign In to Katachiya' })).toBeHidden();
    await expect(openAuth).toBeFocused();
    await openAuth.click();
    await expect(page.getByLabel('Email address')).toHaveValue('retained-form@example.invalid');
  });
});
