import { test, expect } from '@playwright/test';

async function openAdverbPractice(page) {
  await Promise.all([
    page.waitForResponse((response) => response.url().includes('/data/verb-lexicon.json')),
    page.goto('./'),
  ]);
  await page.getByRole('tab', { name: 'Tools', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Search for a word or conjugation form', exact: true })
    .fill('優しく');
  await page.getByRole('button', { name: 'Practice this form', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Answer', exact: true })).toBeVisible();
}

test.describe('Reviewed Sentence practice', () => {
  for (const spelling of ['かわいい', '可愛い']) {
    test(`${spelling} lookup does not teach the unavailable appearance form`, async ({ page }) => {
      await Promise.all([
        page.waitForResponse((response) => response.url().includes('/data/verb-lexicon.json')),
        page.goto('./'),
      ]);
      await page.getByRole('tab', { name: 'Tools', exact: true }).click();
      await page
        .getByRole('textbox', { name: 'Search for a word or conjugation form', exact: true })
        .fill(spelling);
      await page
        .getByRole('button', {
          name: new RegExp(`^${spelling} Adj[.] Plain Present exact`),
        })
        .click();
      await page.getByText('Show full word reference', { exact: true }).click();

      const reference = page.getByRole('tabpanel', { name: 'Lookup', exact: true });
      await expect(reference.getByRole('row').filter({ hasText: 'Too Much' })).toHaveCount(1);
      const unavailable = reference.getByRole('row').filter({ hasText: 'Looks Like' });
      await expect(unavailable).toContainText('unavailable');
      await expect(unavailable.getByRole('cell').nth(1)).toBeEmpty();
      await expect(unavailable).not.toContainText(/かわいそう|可愛そう|Drop い/);
    });
  }

  test('piano causative lookup launches Practice with the corrected kana answer', async ({
    page,
  }) => {
    await Promise.all([
      page.waitForResponse((response) => response.url().includes('/data/verb-lexicon.json')),
      page.goto('./'),
    ]);
    await page.getByRole('tab', { name: 'Tools', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Search for a word or conjugation form', exact: true })
      .fill('弾かせる');
    await page.getByRole('button', { name: 'Practice this form', exact: true }).click();
    await expect(page.getByRole('tabpanel', { name: 'Practice', exact: true })).toContainText(
      '弾く',
    );
    await page.getByRole('textbox', { name: 'Answer', exact: true }).fill('ひかせる');
    await expect(page.getByText('Correct.', { exact: true }).last()).toBeVisible();
  });

  test('piano causative accepts the hiku reading typed in romaji', async ({ page }) => {
    await Promise.all([
      page.waitForResponse((response) => response.url().includes('/data/verb-lexicon.json')),
      page.goto('./'),
    ]);
    await page.getByRole('tab', { name: 'Tools', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Search for a word or conjugation form', exact: true })
      .fill('弾かせる');
    const lookup = page.getByRole('tabpanel', { name: 'Lookup', exact: true });
    await expect(lookup.locator('ruby[aria-label="弾く"] rt').first()).toHaveAttribute(
      'data-reading',
      'ひく',
    );
    await expect(lookup.locator('rt[data-reading*="はじ"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Practice this form', exact: true }).click();
    await page.getByRole('textbox', { name: 'Answer', exact: true }).fill('hikaseru');
    await expect(page.getByText('Correct.', { exact: true }).last()).toBeVisible();
    await expect(
      page
        .getByRole('tabpanel', { name: 'Practice', exact: true })
        .locator('rt[data-reading*="はじ"]'),
    ).toHaveCount(0);
  });

  test('320px context stays visible and review fills the correct paired sentence', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await openAdverbPractice(page);
    await page.getByRole('button', { name: 'Sentence off', exact: true }).click();
    const panel = page.getByRole('tabpanel', { name: 'Practice', exact: true });
    await expect(panel).toContainText('子どもに');
    await expect(page.getByText('Sentence context', { exact: true })).toHaveCount(0);
    await page.getByRole('textbox', { name: 'Fill only the blank', exact: true }).fill('zzzz');
    await page.getByRole('button', { name: 'Check (Enter)', exact: true }).click();
    await expect(panel).toContainText('子どもに優しく話す。');
    await expect(page.getByText('I speak gently to a child.', { exact: true })).toBeVisible();
    await expect(panel).not.toContainText('[______]');
    await expect(page.getByText('Not quite.', { exact: true }).last()).toBeVisible();
  });

  test('the first する exercise waits for the reviewed polite past sentence', async ({
    page,
    context,
  }) => {
    const word = { dict: 'する', reading: 'する', meaning: 'to do', group: 'suru' };
    await page.addInitScript((starter) => {
      sessionStorage.setItem(
        'jp-study-current',
        JSON.stringify({ ...starter, word: starter, type: 'polite-past' }),
      );
    }, word);
    let releaseLexicon;
    const allowLexicon = new Promise((resolve) => {
      releaseLexicon = resolve;
    });
    await context.route('**/data/verb-lexicon.json', async (route) => {
      await allowLexicon;
      await route.continue();
    });

    try {
      await page.goto('./');
      await page.getByRole('button', { name: 'Sentence off', exact: true }).click();
      await expect(page.getByText('Loading sentence context…')).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Answer', exact: true })).toHaveCount(0);
    } finally {
      releaseLexicon();
    }

    await expect(page.getByRole('textbox', { name: 'Fill only the blank' })).toBeVisible();
    await expect(page.locator('[data-sentence-mode="forward-cloze"]')).toContainText('宿題');
    await page.getByRole('button', { name: 'Reveal', exact: true }).click();
    await expect(page.locator('[data-sentence-mode="forward-cloze"]')).toContainText('しました');
    await expect(page.getByText('I did my homework.', { exact: true })).toBeVisible();
  });

  test('cold offline context continues ordinary Practice and retains Sentence preference', async ({
    page,
    context,
  }) => {
    // Firefox may reuse an HTTP-cached approved response in offline mode.
    // Intercept both context sources before navigation to model a truly cold miss.
    await context.route('**/data/sentences/**', (route) => route.abort('internetdisconnected'));
    await context.route('**/rest/v1/sentences?**', (route) => route.abort('internetdisconnected'));
    await openAdverbPractice(page);
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Sentence off', exact: true }).click();
    await expect(
      page.getByText('Sentence context is unavailable for this card. Practice the word below.', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Answer', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Type', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('button', { name: 'Kana help on', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sentence on', exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: 'Answer', exact: true }).fill('yasashiku');
    await expect(page.getByText('Correct.', { exact: true }).last()).toBeVisible();
    await expect(page.getByText('1 right / 1 attempt', { exact: true }).first()).toBeVisible();
  });
});
