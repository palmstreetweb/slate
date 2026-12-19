import { test, expect, type Page, type Route } from '@playwright/test';
import { appendFileSync } from 'node:fs';

/**
 * Event readiness: the published form at /forms/{EVENT_SLUG}, walked the way
 * an attendee would on every device in playwright.event.config.ts.
 *
 * Submits are answered by the test (nothing is stored) unless
 * EVENT_REAL_SUBMIT=1, which lets one real submit through per device and
 * appends each stored id to EVENT_SUBMIT_LOG so the run can be cleaned up.
 */

const SLUG = process.env.EVENT_SLUG;
const REAL = process.env.EVENT_REAL_SUBMIT === '1';
const LOG = process.env.EVENT_SUBMIT_LOG ?? 'test-results/event-submits.log';

test.skip(!SLUG, 'Set EVENT_SLUG to the published form slug.');

type Question = {
  id: string;
  type: string;
  title?: string;
  required?: boolean;
  options?: unknown[];
  acceptLabel?: string;
  declineLabel?: string;
};

type PublishedForm = {
  name: string;
  questions: Question[];
};

const isSubmit = (method: string, url: string) =>
  method === 'POST' && /submitresponse/.test(url) && !/op=/.test(url);

/** Opens the form and returns its published name and questions as the page received them. */
async function open(page: Page): Promise<PublishedForm> {
  const res = page.waitForResponse(
    (r) =>
      /submitresponse/.test(r.url()) && /op=form/.test(r.url()) && r.request().method() === 'GET',
  );
  await page.goto(`/forms/${SLUG}`);
  const body = await (await res).json();
  await expect(page.getByRole('button', { name: /^Start/ })).toBeVisible();
  return { name: String(body.name ?? ''), questions: body.schema.questions as Question[] };
}

/** Fakes the submit (unless REAL) and records every payload sent. */
async function captureSubmits(page: Page, respond?: (route: Route, n: number) => Promise<void>) {
  const bodies: Record<string, unknown>[] = [];
  await page.route(/submitresponse/, async (route) => {
    const req = route.request();
    if (!isSubmit(req.method(), req.url())) return route.continue();
    bodies.push(JSON.parse(req.postData() ?? '{}'));
    if (respond) return respond(route, bodies.length);
    if (REAL) return route.continue();
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '{"id":"e2e-fake"}',
    });
  });
  return bodies;
}

const stage = (page: Page) => page.locator('.slate-stage-content').last();

/** The current question's title text. */
const title = (page: Page) => stage(page).locator('.slate-title').first();

/** Layout an attendee would notice: sideways scroll, a header over the question, a wrapped back label. */
async function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > window.innerWidth + 1)
      out.push(`page scrolls sideways (${doc.scrollWidth} > ${window.innerWidth})`);
    const brand = document.querySelector('.slate-brand')?.getBoundingClientRect();
    const stageEl = [...document.querySelectorAll('.slate-stage-content')].pop();
    const first = stageEl
      ?.querySelector('.slate-step-badge, .slate-title')
      ?.getBoundingClientRect();
    if (brand && first && brand.bottom > first.top + 1 && brand.height > 0)
      out.push(
        `header (bottom ${Math.round(brand.bottom)}) overlaps question (top ${Math.round(first.top)})`,
      );
    const back = document.querySelector('.slate-back');
    if (back) {
      const lines = new Set([...back.getClientRects()].map((r) => Math.round(r.top)));
      const r = back.getBoundingClientRect();
      if (r.height > 34 || lines.size > 1)
        out.push(`back button wraps (${Math.round(r.height)}px tall)`);
    }
    for (const opt of stageEl?.querySelectorAll('[role=radio],[role=checkbox]') ?? []) {
      const r = opt.getBoundingClientRect();
      if (r.right > window.innerWidth + 1 || r.left < -1)
        out.push(`option off screen: ${opt.textContent?.slice(0, 30)}`);
    }
    return out;
  });
}

/** Answers the current question (Accept on legal; LAST option on choices so below-the-fold options are exercised). */
async function answer(page: Page, q: Question) {
  if (q.type === 'legal') {
    await stage(page).getByRole('radio').first().click();
    return;
  }
  if (q.type === 'single_choice') {
    const opts = stage(page).getByRole('radio');
    await opts.last().click();
    return;
  }
  if (q.type === 'multi_choice') {
    const opts = stage(page).getByRole('checkbox');
    await opts.first().click();
    await opts.last().click();
    await expect(opts.last()).toHaveAttribute('aria-checked', 'true');
    await stage(page).getByRole('button', { name: /^OK/ }).click();
    return;
  }
  throw new Error(`event spec has no driver for question type ${q.type}`);
}

const plain = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

function at<T>(list: T[], i: number): T {
  const item = list[i];
  if (item === undefined) throw new Error(`expected an item at ${i} of ${list.length}`);
  return item;
}

async function expectOn(page: Page, q: Question) {
  await expect(title(page)).toHaveText(plain(q.title), { timeout: 10_000 });
}

test('an attendee can finish the whole form, and it lays out cleanly on every step', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const bodies = await captureSubmits(page);
  const storedIds: string[] = [];
  page.on('response', async (r) => {
    if (isSubmit(r.request().method(), r.url()) && r.ok()) {
      const id = (await r.json().catch(() => ({})))?.id;
      if (typeof id === 'string') storedIds.push(id);
    }
  });

  const { name, questions } = await open(page);
  const asked = questions.filter((q) => q.type !== 'welcome' && q.type !== 'thanks');
  const thanks = questions.find((q) => q.type === 'thanks');
  expect(asked.length).toBeGreaterThan(0);
  if (name) await expect(page).toHaveTitle(name);
  await expect(page.locator('body')).not.toContainText(/powered by|palm street/i);
  expect(await layoutProblems(page)).toEqual([]);

  await page.getByRole('button', { name: /^Start/ }).click();
  for (const q of asked) {
    await expectOn(page, q);
    const problems = await layoutProblems(page);
    expect(problems, `layout on "${q.id}"`).toEqual([]);
    await answer(page, q);
  }

  await expect(page.getByText('response received')).toBeVisible({ timeout: 20_000 });
  if (thanks?.title) await expect(title(page)).toHaveText(plain(thanks.title));
  expect(await layoutProblems(page)).toEqual([]);

  expect(bodies).toHaveLength(1);
  const answers = (at(bodies, 0).answers ?? {}) as Record<string, unknown>;
  for (const q of asked) expect(answers[q.id], `answer for ${q.id}`).toBeTruthy();
  expect(errors).toEqual([]);

  if (REAL) {
    expect(storedIds).toHaveLength(1);
    appendFileSync(LOG, `${storedIds[0]}\n`);
  }
});

test('declining consent ends the form without sending, and Back returns to accept', async ({
  page,
}) => {
  const bodies = await captureSubmits(page);
  const { questions } = await open(page);
  const asked = questions.filter((q) => q.type !== 'welcome' && q.type !== 'thanks');
  const legalIdx = asked.findIndex((q) => q.type === 'legal');
  test.skip(legalIdx < 0, 'no legal/consent question');

  await page.getByRole('button', { name: /^Start/ }).click();
  for (const q of asked.slice(0, legalIdx)) {
    await expectOn(page, q);
    await answer(page, q);
  }
  const legal = at(asked, legalIdx);
  await expectOn(page, legal);
  await stage(page).getByRole('radio').nth(1).click();
  await expect(title(page)).toHaveText('Thanks for your time.', { timeout: 10_000 });
  expect(bodies).toEqual([]);
  expect(await layoutProblems(page)).toEqual([]);

  await page.getByRole('button', { name: /back/ }).click();
  await expectOn(page, legal);
  await stage(page).getByRole('radio').first().click();
  if (asked[legalIdx + 1]) await expectOn(page, at(asked, legalIdx + 1));
});

test('a required question cannot be skipped', async ({ page }) => {
  await captureSubmits(page);
  const { questions } = await open(page);
  const firstRequired = questions.find((q) => q.required);
  test.skip(!firstRequired, 'no required question');
  await page.getByRole('button', { name: /^Start/ }).click();
  for (const q of questions.filter((x) => x.type !== 'welcome')) {
    await expectOn(page, q);
    if (q.id === firstRequired!.id) break;
    await answer(page, q);
  }
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  await expectOn(page, firstRequired!);
});

test('back keeps earlier answers', async ({ page }) => {
  await captureSubmits(page);
  const { questions } = await open(page);
  const asked = questions.filter((q) => q.type !== 'welcome' && q.type !== 'thanks');
  const idx = asked.findIndex(
    (q, i) => q.type === 'single_choice' && asked[i + 1]?.type === 'single_choice',
  );
  test.skip(idx < 0, 'needs two single-choice questions in a row');
  await page.getByRole('button', { name: /^Start/ }).click();
  for (const q of asked.slice(0, idx)) {
    await expectOn(page, q);
    await answer(page, q);
  }
  const q1 = at(asked, idx);
  const q2 = at(asked, idx + 1);
  await expectOn(page, q1);
  await stage(page).getByRole('radio').nth(1).click();
  await expectOn(page, q2);
  await page.getByRole('button', { name: /back/ }).click();
  await expectOn(page, q1);
  await expect(stage(page).getByRole('radio').nth(1)).toHaveAttribute('aria-checked', 'true');
});

test('a reload mid-form picks up where the attendee left off', async ({ page }) => {
  await captureSubmits(page);
  const { questions } = await open(page);
  const asked = questions.filter((q) => q.type !== 'welcome' && q.type !== 'thanks');
  test.skip(asked.length < 4, 'form too short');
  await page.getByRole('button', { name: /^Start/ }).click();
  for (const q of asked.slice(0, 3)) {
    await expectOn(page, q);
    await answer(page, q);
  }
  const fourth = at(asked, 3);
  await expectOn(page, fourth);
  await page.reload();
  await page
    .getByRole('dialog', { name: 'Resume saved progress' })
    .getByRole('button', { name: 'Resume' })
    .click();
  await expectOn(page, fourth);
  expect(await layoutProblems(page)).toEqual([]);
});

test('a dropped connection on submit keeps the answers and Retry sends them', async ({ page }) => {
  test.skip(REAL, 'fault injection runs on faked submits only');
  let fail = true;
  const bodies = await captureSubmits(page, async (route) => {
    if (fail) {
      fail = false;
      return route.abort('internetdisconnected');
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '{"id":"e2e-fake"}',
    });
  });
  const { questions } = await open(page);
  const asked = questions.filter((q) => q.type !== 'welcome' && q.type !== 'thanks');
  await page.getByRole('button', { name: /^Start/ }).click();
  for (const q of asked) {
    await expectOn(page, q);
    await answer(page, q);
  }
  await expect(title(page)).toHaveText('Not sent yet.', { timeout: 20_000 });
  await expect(page.locator('.slate-err')).toBeVisible();
  expect(await layoutProblems(page)).toEqual([]);
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('response received')).toBeVisible({ timeout: 20_000 });
  expect(bodies).toHaveLength(2);
  expect(at(bodies, 1).answers).toEqual(at(bodies, 0).answers);
});
