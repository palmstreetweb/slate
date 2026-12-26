/**
 * Neon Function: collaborator invite emails (ADR-079).
 * Deploy: neon functions deploy invitesend --src neon/functions/invite-send
 * Needs migration 025. Env: RESEND_API_KEY, NEON_AUTH_URL; optional STUDIO_URL,
 * INVITE_EMAIL_FROM, INVITE_REPLY_TO.
 *
 * POST /  Authorization: Bearer <user JWT>  { formId, email }
 * The owner already added the collaborator through add_form_collaborator. This
 * Function checks the JWT, confirms the caller owns the live form and that the
 * address is on it, rate-limits, then sends one Resend message. A missing row
 * and a form the caller does not own look the same (404). Rate-table errors
 * deny (503). The SPA treats a failed send as "added, email not sent".
 */

import { createHash } from 'node:crypto';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { Pool } from 'pg';
import { verifyUserJwt } from './authJwt.js';
import { buildInviteEmail, INVITE_EMAIL_FROM, INVITE_REPLY_TO } from './inviteEmail.js';
import { clientIp } from './requestIp.js';

const SEND_TIMEOUT_MS = 8000;
const DEFAULT_STUDIO_URL = 'https://slateforms.vercel.app';
const MAX_BODY_BYTES = 2048;
const OWNER_HOUR_MAX = 20;
const TO_HOUR_MAX = 5;
const IP_HOUR_MAX = 40;
const ALL_HOUR_MAX = 200;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 3,
  query_timeout: 10_000,
});
pool.on('connect', (client) => {
  void client
    .query('set statement_timeout = 8000; set lock_timeout = 4000')
    .catch((err: unknown) => console.warn('[pool] timeouts not set', String(err).slice(0, 120)));
});

const app = new Hono();
app.use('*', cors({ origin: '*', exposeHeaders: ['Retry-After'], maxAge: 7200 }));

app.get('/', (c) => c.json({ ok: true, service: 'invitesend' }));

app.post('/', async (c) => {
  if (!process.env.DATABASE_URL) {
    return c.json({ error: 'Server misconfigured' }, 500);
  }
  const resendKey = process.env.RESEND_API_KEY?.trim() ?? '';
  if (!resendKey) {
    console.error('[invitesend] RESEND_API_KEY is not set');
    return c.json({ error: 'Server misconfigured' }, 500);
  }

  const token = bearerToken(c.req.header('authorization') ?? '');
  const claims = token ? await verifyUserJwt(token).catch(() => null) : null;
  if (!claims) return c.json({ error: 'Sign in again, then retry.' }, 401);

  const raw = await c.req.text();
  if (raw.length > MAX_BODY_BYTES) return c.json({ error: 'Payload too large' }, 413);
  const body = parseBody(raw);
  if (!body) return c.json({ error: 'Send a form and an email address.' }, 400);

  const ip = clientIp((name) => c.req.header(name));
  const allowed = await takeInviteRates(claims.sub, body.email, ip);
  if (allowed === 'error') return c.json({ error: 'Invite email is unavailable.' }, 503);
  if (allowed === 'deny') {
    return c.json({ error: 'Too many invite emails. Try again later.' }, 429, {
      'Retry-After': '3600',
    });
  }

  const row = await loadInviteTarget(claims.sub, body.formId, body.email);
  if (!row) return c.json({ error: 'Form not found' }, 404);

  const studioUrl = httpsOrigin(process.env.STUDIO_URL) ?? DEFAULT_STUDIO_URL;
  const email = buildInviteEmail({
    inviterEmail: row.owner_email,
    formName: row.form_name,
    editUrl: `${studioUrl}/forms/${encodeURIComponent(body.formId)}/edit`,
  });

  const from = process.env.INVITE_EMAIL_FROM?.trim() || INVITE_EMAIL_FROM;
  const replyTo = process.env.INVITE_REPLY_TO?.trim() || INVITE_REPLY_TO;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `invite-${body.formId}-${body.email}`,
      },
      body: JSON.stringify({
        from,
        to: [body.email],
        reply_to: replyTo,
        subject: email.subject,
        html: email.html,
        text: email.text,
        headers: {
          'X-Entity-Ref-ID': `invite-${body.formId}-${body.email}`,
        },
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.warn('[invitesend] Resend', res.status, detail.slice(0, 200));
      return c.json({ error: 'Could not send the invite email.' }, 502);
    }
  } catch (err) {
    console.warn('[invitesend] send failed', String(err).slice(0, 200));
    return c.json({ error: 'Could not send the invite email.' }, 502);
  }
  return c.json({ ok: true, sent: true });
});

function bearerToken(header: string): string | null {
  const m = /^Bearer\s+(\S+)/i.exec(header.trim());
  return m?.[1] ?? null;
}

function parseBody(raw: string): { formId: string; email: string } | null {
  try {
    const value = JSON.parse(raw) as { formId?: unknown; email?: unknown };
    const formId = typeof value.formId === 'string' ? value.formId.trim() : '';
    const email = typeof value.email === 'string' ? value.email.trim().toLowerCase() : '';
    if (!/^f_[a-z0-9]{6,64}$/i.test(formId)) return null;
    if (email.length < 3 || email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return null;
    }
    return { formId, email };
  } catch {
    return null;
  }
}

function httpsOrigin(value: string | undefined): string | null {
  try {
    const url = new URL((value ?? '').trim());
    return url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

async function takeInviteRates(
  ownerId: string,
  toEmail: string,
  ip: string,
): Promise<'allow' | 'deny' | 'error'> {
  const owner = hashKey(ownerId);
  const to = hashKey(toEmail);
  try {
    const { rows } = await pool.query<{ allowed: boolean }>(
      `select allowed from public.consume_submit_rates($1::text[], $2::integer[], $3::integer[])`,
      [
        [`invite:owner:${owner}`, `invite:to:${to}`, `invite:ip:${ip}`, 'invite:all'],
        [3600, 3600, 3600, 3600],
        [OWNER_HOUR_MAX, TO_HOUR_MAX, IP_HOUR_MAX, ALL_HOUR_MAX],
      ],
    );
    if (rows[0]?.allowed === true) return 'allow';
    if (rows[0]?.allowed === false) return 'deny';
    return 'error';
  } catch (err) {
    console.error('[invitesend] rate check failed', String(err).slice(0, 160));
    return 'error';
  }
}

async function loadInviteTarget(
  ownerId: string,
  formId: string,
  email: string,
): Promise<{ form_name: string; owner_email: string } | null> {
  const { rows } = await pool.query<{ form_name: string; owner_email: string }>(
    `select coalesce(nullif(btrim(f.name), ''), 'Untitled form') as form_name,
            lower(u.email) as owner_email
       from public.forms f
       join neon_auth."user" u on u.id::text = f.owner_id
       join public.form_collaborators c
         on c.form_id = f.id and c.email = $3
      where f.id = $1
        and f.owner_id = $2
        and f.deleted_at is null
        and u.email is not null`,
    [formId, ownerId, email],
  );
  const row = rows[0];
  if (!row?.owner_email) return null;
  return row;
}

function hashKey(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 32);
}

export default app;
