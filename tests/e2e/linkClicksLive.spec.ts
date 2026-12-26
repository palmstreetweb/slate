import { expect, test, type Page, type Route } from '@playwright/test';

const SLUG = '11223344';
const FORM_ID = 'f_abcdefghijkl';
const SCHEMA = {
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
    { id: 'thanks', type: 'thanks', title: 'Thanks' },
  ],
};

async function mockSubmit(page: Page, clicks: unknown[]) {
  await page.route('**/e2e-submit**', async (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: FORM_ID,
          name: 'Link Study',
          slug: SLUG,
          locked: false,
          schema: SCHEMA,
        }),
      });
      return;
    }
    const body = req.postData() ?? '';
    try {
      const parsed = JSON.parse(body) as { op?: string };
      if (parsed.op === 'click') clicks.push(parsed);
    } catch {
      /* ignore */
    }
    await route.fulfill({ status: 204, body: '' });
  });
}

test.describe('Live form link click tracking', () => {
  test('https, mailto, and tel clicks beacon the form and URL', async ({ page }) => {
    const clicks: unknown[] = [];
    await mockSubmit(page, clicks);
    await page.goto(`/forms/${SLUG}`);
    const site = page.getByRole('link', { name: 'the site' });
    await expect(site).toBeVisible();
    await expect(site).toHaveAttribute('href', 'https://jw.org/medical');
    await expect(site).toHaveAttribute('target', '_blank');

    const popupPromise = page.waitForEvent('popup');
    await site.click();
    const popup = await popupPromise;
    expect(popup.url()).toMatch(/jw\.org/i);
    await popup.close();

    await expect(page.getByRole('link', { name: 'mail us' })).toHaveAttribute(
      'href',
      'mailto:hello@example.com',
    );
    await expect(page.getByRole('link', { name: 'call' })).toHaveAttribute('href', 'tel:+15551212');

    await page.getByRole('link', { name: 'mail us' }).click({ force: true });
    await page.getByRole('link', { name: 'call' }).click({ force: true });

    await expect.poll(() => clicks.length).toBeGreaterThanOrEqual(3);
    expect(clicks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          op: 'click',
          formId: FORM_ID,
          url: 'https://jw.org/medical',
        }),
        expect.objectContaining({
          op: 'click',
          formId: FORM_ID,
          url: 'mailto:hello@example.com',
        }),
        expect.objectContaining({
          op: 'click',
          formId: FORM_ID,
          url: 'tel:+15551212',
        }),
      ]),
    );
  });
});
