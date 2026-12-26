/** @vitest-environment node */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fillUnlockToken } from '../neon/functions/submit-response/fillLock.js';
import { rateCalls, resetFnDb, type newFnDbState } from './_fnDb.js';

const db = vi.hoisted(() => ({ state: null as unknown as ReturnType<typeof newFnDbState> }));

vi.mock('pg', async () => {
  const m = await import('./_fnDb.js');
  db.state = m.newFnDbState();
  return { Pool: m.fnDbPool(db.state) };
});

const FORM = 'f_abcdefghijkl';
const HASH = '$2a$08$abcdefghijklmnopqrstuuJ7gq0l1m9cQ4n3o8c5w2y1z0x9v8u7t';
const IP = '203.0.113.7';
const SITE = 'https://jw.org/medical';
const MAIL = 'mailto:hello@example.com';
const TEL = 'tel:+15551212';

const schema = {
  questions: [
    {
      id: 'thanks',
      type: 'thanks',
      title: 'Thanks',
      subtitle: `See [[h=${encodeURIComponent(SITE)}:the site]], [[h=${encodeURIComponent(MAIL)}:mail]], or [[h=${encodeURIComponent(TEL)}:call]].`,
    },
  ],
};

let app: { request: (path: string, init: RequestInit) => Response | Promise<Response> };
const savedDb = process.env.DATABASE_URL;

function setForm(extra: Record<string, unknown> = {}) {
  db.state.forms.set(FORM, {
    id: FORM,
    name: 'Study',
    slug: '11223344',
    status: 'published',
    deleted_at: null,
    owner_id: 'u_owner_x',
    fill_password_hash: null,
    published_schema: schema,
    ...extra,
  } as never);
}

function click(body: unknown, headers: Record<string, string> = { 'X-Forwarded-For': IP }) {
  return app.request('/', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

beforeAll(async () => {
  process.env.DATABASE_URL = 'postgres://test@localhost/test';
  const mod = await import('../neon/functions/submit-response/index.js');
  app = mod.default;
});

afterAll(() => {
  if (savedDb === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = savedDb;
});

beforeEach(() => {
  resetFnDb(db.state);
  setForm();
});

describe('submitresponse op=click (ADR-080)', () => {
  it('records https, mailto, and tel clicks for a published form', async () => {
    for (const [url, label] of [
      [SITE, 'the site'],
      [MAIL, 'mail'],
      [TEL, 'call'],
    ] as const) {
      const res = await click({ op: 'click', formId: FORM, url, label });
      expect(res.status, url).toBe(204);
    }
    expect(db.state.clicks.map((c) => c.url)).toEqual([SITE, MAIL, TEL]);
    expect(db.state.clicks[0]?.label).toBe('the site');
    expect(rateCalls(db.state).length).toBe(3);
  });

  it('refuses a bad scheme, unknown URL, or junk form id with no insert', async () => {
    expect((await click({ op: 'click', formId: FORM, url: 'javascript:alert(1)' })).status).toBe(400);
    expect((await click({ op: 'click', formId: FORM, url: 'https://evil.example/' })).status).toBe(
      400,
    );
    expect((await click({ op: 'click', formId: 'x', url: SITE })).status).toBe(400);
    expect(db.state.clicks).toHaveLength(0);
  });

  it('does not record clicks for a draft or missing form', async () => {
    setForm({ status: 'draft' });
    expect((await click({ op: 'click', formId: FORM, url: SITE })).status).toBe(404);
    db.state.forms.clear();
    expect((await click({ op: 'click', formId: FORM, url: SITE })).status).toBe(404);
    expect(db.state.clicks).toHaveLength(0);
  });

  it('requires the unlock token on a password-locked form', async () => {
    setForm({ fill_password_hash: HASH });
    expect((await click({ op: 'click', formId: FORM, url: SITE })).status).toBe(401);
    const token = fillUnlockToken(FORM, HASH);
    expect((await click({ op: 'click', formId: FORM, url: SITE, unlockToken: token })).status).toBe(
      204,
    );
    expect(db.state.clicks).toHaveLength(1);
  });

  it('fails closed when the rate table errors, and 429s when over budget', async () => {
    db.state.fail.rate = true;
    expect((await click({ op: 'click', formId: FORM, url: SITE })).status).toBe(503);
    expect(db.state.clicks).toHaveLength(0);

    db.state.fail.rate = false;
    const { LIMITS } = await import('../neon/functions/submit-response/index.js');
    db.state.buckets.set(`click:ip:${IP}`, { start: Date.now(), count: LIMITS.clickIp });
    const denied = await click({ op: 'click', formId: FORM, url: SITE });
    expect(denied.status).toBe(429);
    expect(db.state.clicks).toHaveLength(0);
  });

  it('aggregates per URL in the in-memory store the way list_form_link_clicks would', async () => {
    await click({ op: 'click', formId: FORM, url: SITE, label: 'the site' });
    await click({ op: 'click', formId: FORM, url: SITE, label: 'the site' });
    await click({ op: 'click', formId: FORM, url: MAIL, label: 'mail' });
    const byUrl = new Map<string, number>();
    for (const row of db.state.clicks) byUrl.set(row.url, (byUrl.get(row.url) ?? 0) + 1);
    expect(byUrl.get(SITE)).toBe(2);
    expect(byUrl.get(MAIL)).toBe(1);
  });
});
