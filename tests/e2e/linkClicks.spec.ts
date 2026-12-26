import { expect, test, type Page } from '@playwright/test';

const FORM = {
  id: 'f_e2e_links',
  name: 'Link Study',
  slug: '11223344',
  createdAt: '2026-12-26T00:00:00Z',
  updatedAt: '2026-12-26T00:00:00Z',
  status: 'published',
  publishedSchema: {
    brand: { name: 'Link Study' },
    theme: 'classic',
    themeMode: 'light',
    questions: [
      {
        id: 'welcome',
        type: 'welcome',
        title: 'Welcome',
        subtitle:
          'Open [[h=https%3A%2F%2Fjw.org%2Fmedical:the site]], [[h=mailto%3Ahello%40example.com:mail us]], or [[h=tel%3A%2B15551212:call]].',
        cta: 'Start',
      },
      { id: 'q_name', type: 'short_text', title: 'Your name?' },
      { id: 'thanks', type: 'thanks', title: 'Thanks' },
    ],
  },
  schema: {
    brand: { name: 'Link Study' },
    theme: 'classic',
    themeMode: 'light',
    questions: [
      {
        id: 'welcome',
        type: 'welcome',
        title: 'Welcome',
        subtitle:
          'Open [[h=https%3A%2F%2Fjw.org%2Fmedical:the site]], [[h=mailto%3Ahello%40example.com:mail us]], or [[h=tel%3A%2B15551212:call]].',
        cta: 'Start',
      },
      { id: 'q_name', type: 'short_text', title: 'Your name?' },
      { id: 'thanks', type: 'thanks', title: 'Thanks' },
    ],
  },
};

async function seed(page: Page, clicks: unknown[] | null) {
  await page.addInitScript(
    ({ form, clicks: rows }) => {
      localStorage.setItem('slate-forms', JSON.stringify([form]));
      localStorage.setItem(
        'slate-submissions',
        JSON.stringify([
          {
            id: 's_e2e_link',
            formId: form.id,
            receivedAt: '2026-12-26T12:00:00Z',
            answers: { q_name: 'Ada' },
            meta: {
              startedAt: '2026-12-26T12:00:00Z',
              completedAt: '2026-12-26T12:00:00Z',
              durationMs: 1000,
              questionsVisited: [],
              hiddenFields: {},
            },
          },
          {
            id: 's_e2e_link2',
            formId: form.id,
            receivedAt: '2026-12-26T12:01:00Z',
            answers: { q_name: 'Grace' },
            meta: {
              startedAt: '2026-12-26T12:01:00Z',
              completedAt: '2026-12-26T12:01:00Z',
              durationMs: 1000,
              questionsVisited: [],
              hiddenFields: {},
            },
          },
        ]),
      );
      localStorage.setItem('slate-responses-view', 'summary');
      if (rows) {
        localStorage.setItem('slate-link-clicks', JSON.stringify({ [form.id]: rows }));
      }
    },
    { form: FORM, clicks },
  );
}

function trackClicks(page: Page) {
  const hits: string[] = [];
  page.on('request', (req) => {
    const body = req.postData() ?? '';
    if (body.includes('"op":"click"') || body.includes('"op": "click"')) hits.push(body);
  });
  return hits;
}

test.describe('Link clicks in the studio', () => {
  test('preview link clicks do not fire tracking', async ({ page }) => {
    await seed(page, null);
    const hits = trackClicks(page);
    await page.goto(`/forms/${FORM.id}/preview`);
    const site = page.getByRole('link', { name: 'the site' });
    await expect(site).toBeVisible();
    await expect(site).toHaveAttribute('href', 'https://jw.org/medical');
    await site.click({ force: true });
    await page.getByRole('link', { name: 'mail us' }).click({ force: true });
    await page.waitForTimeout(300);
    expect(hits).toEqual([]);
  });

  test('editor canvas link clicks do not fire tracking', async ({ page }) => {
    await seed(page, null);
    const hits = trackClicks(page);
    await page.goto(`/forms/${FORM.id}/edit`);
    await expect(page.getByText('LIVE PREVIEW')).toBeVisible();
    const site = page.locator('[data-slate-preview] a[href="https://jw.org/medical"]');
    await expect(site).toBeVisible();
    await site.click();
    await page.waitForTimeout(300);
    expect(hits).toEqual([]);
  });

  test('Results shows Link Clicks counts on desktop', async ({ page }) => {
    await seed(page, [
      { url: 'https://jw.org/medical', label: 'the site', clicks: 3 },
      { url: 'mailto:hello@example.com', label: 'mail us', clicks: 1 },
    ]);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/forms/${FORM.id}/submissions`);
    await expect(page.getByRole('heading', { name: 'Link Clicks' })).toBeVisible();
    await expect(page.getByText('the site')).toBeVisible();
    await expect(page.getByText('https://jw.org/medical')).toBeVisible();
    await expect(page.getByText('3 clicks')).toBeVisible();
    await expect(page.getByText('150% of responses')).toBeVisible();
    await expect(page.getByText('50% of responses', { exact: true })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    );
    expect(overflow).toBe(true);
  });

  test('Results Link Clicks stays readable at 375px', async ({ page }) => {
    await seed(page, [
      {
        url: 'https://jw.org/medical/very/long/path/that/should/wrap',
        label: 'a long label that should wrap instead of clipping',
        clicks: 2,
      },
    ]);
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`/forms/${FORM.id}/submissions`);
    await expect(page.getByRole('heading', { name: 'Link Clicks' })).toBeVisible();
    await expect(page.getByText('a long label that should wrap instead of clipping')).toBeVisible();
    await expect(page.getByText('2 clicks')).toBeVisible();
    const box = await page.locator('.rsp-links').boundingBox();
    expect(box).toBeTruthy();
    expect(box!.width).toBeLessThanOrEqual(375);
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    );
    expect(fits).toBe(true);
  });

  test('Results shows the empty Link Clicks state', async ({ page }) => {
    await seed(page, []);
    await page.goto(`/forms/${FORM.id}/submissions`);
    await expect(page.getByRole('heading', { name: 'Link Clicks' })).toBeVisible();
    await expect(page.getByText(/No link clicks yet/)).toBeVisible();
  });
});
