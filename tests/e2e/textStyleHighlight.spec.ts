import { expect, test, type Page } from '@playwright/test';

const FORM = {
  id: 'f_e2e_text_style',
  name: 'Text Style Check',
  slug: '88223311',
  createdAt: '2026-12-23T00:00:00Z',
  updatedAt: '2026-12-23T00:00:00Z',
  status: 'draft',
  schema: {
    brand: { name: 'Text Style Check' },
    theme: 'swiss',
    themeMode: 'dark',
    questions: [
      {
        id: 'welcome',
        type: 'welcome',
        title: 'Welcome aboard',
        subtitle: 'A short hello',
        cta: 'Start',
      },
      {
        id: 'q_name',
        type: 'short_text',
        title: 'Company or project name',
        description: 'Leave blank if personal',
        required: true,
      },
      {
        id: 'q_choice',
        type: 'single_choice',
        title: 'Pick one',
        options: [
          { label: 'Alpha option', value: 'alpha' },
          { label: 'Beta option', value: 'beta' },
        ],
      },
      {
        id: 'q_matrix',
        type: 'matrix',
        title: 'Rate each item',
        rows: [
          { label: 'Quality', value: 'quality' },
          { label: 'Speed', value: 'speed' },
        ],
        columns: [
          { label: 'Agree', value: 'agree' },
          { label: 'Great', value: 'great' },
        ],
      },
      {
        id: 'q_rank',
        type: 'ranking',
        title: 'Rank these',
        options: [
          { label: 'First pick', value: 'first' },
          { label: 'Second pick', value: 'second' },
        ],
      },
      {
        id: 'note',
        type: 'statement',
        title: 'A note',
        body: 'Please read this carefully',
        cta: 'Continue',
      },
      { id: 'thanks', type: 'thanks', title: 'You are all set', subtitle: 'Thanks for writing' },
    ],
  },
};

async function openQuestion(page: Page, name: string | RegExp) {
  await page.locator('.slate-outline-row').filter({ hasText: name }).click();
  await expect(page.locator('.slate-canvas-frame [data-slate-copy="title"]')).toBeVisible();
}

async function highlightWord(page: Page, path: string, word: string) {
  const node = page.locator(`.slate-canvas-frame [data-slate-copy="${path}"]`).first();
  await expect(node).toBeVisible();
  await node.evaluate((el, phrase) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let textNode: Text | null = null;
    let current = walker.nextNode();
    while (current) {
      if ((current.textContent || '').includes(phrase)) {
        textNode = current as Text;
        break;
      }
      current = walker.nextNode();
    }
    if (!textNode?.textContent) throw new Error(`Could not find “${phrase}”`);
    const start = textNode.textContent.indexOf(phrase);
    const range = document.createRange();
    range.setStart(textNode, start);
    range.setEnd(textNode, start + phrase.length);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 }));
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }));
  }, word);

  await expect(page.getByRole('toolbar', { name: 'Text style' })).toBeVisible();
  await expect
    .poll(async () =>
      (await page.evaluate(() => window.getSelection()?.toString() ?? '')).toLowerCase(),
    )
    .toContain(word.toLowerCase());
  const selBg = await node.evaluate((el) => getComputedStyle(el, '::selection').backgroundColor);
  expect(selBg).not.toBe('rgba(0, 0, 0, 0)');
  expect(selBg).not.toBe('transparent');
}

test.describe('Studio phrase highlight', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((form) => {
      window.localStorage.setItem('slate-forms', JSON.stringify([form]));
    }, FORM);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/forms/${FORM.id}/edit`);
    await expect(page.getByText('LIVE PREVIEW')).toBeVisible();
  });

  test('highlighting Company shows the selection and the toolbar', async ({ page }) => {
    await openQuestion(page, /Company or project name/);
    await highlightWord(page, 'title', 'Company');
    await page.getByRole('button', { name: 'Bold' }).click();
    await expect(
      page.locator('.slate-canvas-frame [data-slate-copy="title"] .slate-em--bold'),
    ).toHaveText('Company');
    await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue(
      'Company or project name',
    );
  });

  test('Draw offers distinct designs and timing', async ({ page }) => {
    await openQuestion(page, /Company or project name/);
    await highlightWord(page, 'title', 'Company');
    await page.getByRole('button', { name: 'Animated underline' }).click();
    await expect(page.getByRole('menu', { name: 'Draw styles' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Circle' }).click();
    await expect(
      page.locator('.slate-canvas-frame [data-slate-copy="title"] .slate-em--draw-circle'),
    ).toHaveText('Company');

    await highlightWord(page, 'title', 'Company');
    await page.getByRole('button', { name: 'Animated underline' }).click();
    await page.getByRole('menuitem', { name: 'Slow' }).click();
    const mark = page.locator('.slate-canvas-frame [data-slate-copy="title"] .slate-em--draw-circle');
    await expect(mark).toHaveClass(/slate-em--time-slow/);
    await expect
      .poll(async () => mark.evaluate((el) => getComputedStyle(el, '::after').animationDuration))
      .toBe('1.2s');
  });

  test('every preview copy surface can be highlighted', async ({ page }) => {
    await openQuestion(page, /Welcome aboard/);
    await highlightWord(page, 'title', 'Welcome');
    await highlightWord(page, 'subtitle', 'hello');

    await openQuestion(page, /Company or project name/);
    await highlightWord(page, 'title', 'Company');
    await highlightWord(page, 'description', 'personal');

    await openQuestion(page, /Pick one/);
    await highlightWord(page, 'option:alpha', 'Alpha');

    await openQuestion(page, /Rate each item/);
    await highlightWord(page, 'row:quality', 'Quality');
    await highlightWord(page, 'col:agree', 'Agree');

    await openQuestion(page, /Rank these/);
    await highlightWord(page, 'option:first', 'First');

    await openQuestion(page, /A note/);
    await highlightWord(page, 'title', 'note');
    await highlightWord(page, 'body', 'carefully');

    await openQuestion(page, /You are all set/);
    await highlightWord(page, 'title', 'all');
    await highlightWord(page, 'subtitle', 'writing');
  });
});
