// @vitest-environment node
/**
 * ADR-079: collaborator invite mail. JWT, owner+row check, fail-closed rates, Resend.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  allowed: true as boolean | 'error',
  row: {
    form_name: 'Roof estimate',
    owner_email: 'owner@example.com',
  } as { form_name: string; owner_email: string } | null,
}));

vi.mock('pg', () => {
  class Pool {
    on() {
      return this;
    }
    async query(sql: string) {
      const q = sql.replace(/\s+/g, ' ');
      if (q.includes('consume_submit_rates')) {
        if (db.allowed === 'error') throw new Error('rate table down');
        return { rows: [{ allowed: db.allowed }] };
      }
      if (q.includes('form_collaborators')) {
        return { rows: db.row ? [db.row] : [] };
      }
      return { rows: [] };
    }
  }
  return { Pool };
});

vi.mock('../neon/functions/invite-send/authJwt.js', () => ({
  verifyUserJwt: async (token: string) => (token === 'good' ? { sub: 'owner-1' } : null),
}));

const fetchMock = vi.fn();

describe('invitesend', () => {
  beforeEach(() => {
    db.allowed = true;
    db.row = { form_name: 'Roof estimate', owner_email: 'owner@example.com' };
    vi.stubEnv('DATABASE_URL', 'postgres://example');
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('STUDIO_URL', 'https://slate.example');
    fetchMock.mockReset().mockResolvedValue(Response.json({ id: 'mail_1' }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function post(body: unknown, token = 'good') {
    const app = (await import('../neon/functions/invite-send/index.js')).default;
    return app.request('/', {
      method: 'POST',
      headers: {
        authorization: token ? `Bearer ${token}` : '',
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.9',
      },
      body: JSON.stringify(body),
    });
  }

  it('sends one invite when the owner added that address', async () => {
    const res = await post({ formId: 'f_abc123def456', email: 'Friend@Example.com' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, sent: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const payload = JSON.parse(String(init.body));
    expect(payload.to).toEqual(['friend@example.com']);
    expect(payload.reply_to).toBe('Palm Street Web <hello@palmstreetweb.com>');
    expect(payload.html).toContain('https://slate.example/forms/f_abc123def456/edit');
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toBe(
      'invite-f_abc123def456-friend@example.com',
    );
  });

  it('rejects a missing or bad token', async () => {
    expect((await post({ formId: 'f_abc123def456', email: 'a@b.co' }, '')).status).toBe(401);
    expect((await post({ formId: 'f_abc123def456', email: 'a@b.co' }, 'bad')).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('hides a form the caller does not own, or an address that is not on it', async () => {
    db.row = null;
    const res = await post({ formId: 'f_abc123def456', email: 'friend@example.com' });
    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fails closed when the rate table errors, and denies when a bucket is full', async () => {
    db.allowed = 'error';
    expect((await post({ formId: 'f_abc123def456', email: 'friend@example.com' })).status).toBe(
      503,
    );
    db.allowed = false;
    expect((await post({ formId: 'f_abc123def456', email: 'friend@example.com' })).status).toBe(
      429,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
