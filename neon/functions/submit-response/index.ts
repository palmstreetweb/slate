/**
 * Neon Function: public form submit (ADR-029, limits ADR-058)
 * + password-locked form unlock (ADR-043, `{ op: 'unlock' }` on the same URL)
 * + the public form lookup (ADR-061, `GET ?op=form&slug=`)
 * + outbound phrase-link clicks (ADR-080, `{ op: 'click' }`, migration 026).
 * Deploy: neon functions deploy submitresponse --src neon/functions/submit-response
 * DATABASE_URL is injected by Neon. Needs migrations 016 (consume_submit_rates,
 * try_fill_password), 017 (lookup_public_form), 019 (close settings,
 * insert_public_submission) and 020 (sign-up slots: forms.signup_slots,
 * signup_left, the slot check in insert_public_submission).
 *
 * Instant estimates (ADR-064): recomputed here from the published schema and
 * the sanitized answers, and stored in meta.estimate; a client value never is.
 *
 * Wave C (ADR-065): pins, locations and availability are re-derived from the
 * published question (a location's in / out of the service area is the
 * server's own); voice notes and photo checklists keep this form's own
 * storage refs only.
 *
 * Sign-up slots (ADR-066): the insert takes each spot under the same per-form
 * lock as the response cap (migration 020), so a slot never holds more than
 * its capacity; a full slot is a 409 with reason 'slot_full', naming the slots
 * and every slot's spots left, and the page sends the respondent back to pick
 * again. The public lookup reports spots left (counts only, never who).
 *
 * Storage quotas (ADR-067, needs migration 021): every file ref the answers
 * keep must be an upload storagesign minted for this form and question that
 * nobody has claimed (or, during the grace, an old page's upload under this
 * form's own prefix); the 6-argument insert checks and claims them in one
 * transaction, else 400 with reason 'files' naming the questions, and nothing
 * is stored. Another form's ref in a file answer is refused the same way. A
 * page's `submitId` (a UUID per fill) makes a retried submit return the
 * response it already stored instead of a duplicate.
 *
 * Closed forms (ADR-063): a form past its closing time is refused (410) right
 * after the gate read, before any charge; a form at its response cap is
 * refused (409) by the insert itself, which counts under a per-form lock so
 * the cap is exact. The public lookup reports both, so the page says "closed"
 * before anyone starts typing.
 *
 * Order (ADR-058): shape checks, honeypot, form lookup and lock, then ONE rate
 * statement that charges every bucket or none and reads the schema only when
 * the charge went through. Junk ids, drafts and locked-without-token requests
 * cost one small read and write nothing.
 *
 * Slug lookups (ADR-061), for op=form and op=unlock alike, are one statement
 * that charges only DISTINCT unknown slugs per IP. Hits are free until the IP
 * is over its miss budget; after that hits are refused too, or the slug
 * oracle would survive.
 */

import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';
import { Pool } from 'pg';
import { fillUnlockToken, isValidUnlockToken } from './fillLock.js';
import { clientIp } from './requestIp.js';
import { clampForQuestion, clampText, isSafeKey, keepFileRefs } from './answerShape.js';
import { fileClaimsOf, foreignRefQuestions } from './fileClaims.js';
import { computeEstimateCore } from './estimate.js';
import { computeScoreCore } from './scoring.js';
import { signupSlotsOf } from './signup.js';
import { formZipAreas } from './geo.js';
import { aboutMinutes, charge, intEnv, ipMax, ownerKey, units, type Bucket } from './rateGate.js';
import {
  clampClickLabel,
  isFormId,
  normalizeClickUrl,
  schemaHasHref,
} from './linkClick.js';

/** Hard caps on what one submission may carry (ADR-046, ADR-058). */
const MAX_BODY_BYTES = 64 * 1024;
const MAX_ANSWER_KEYS = 200;
const MAX_VISITED = 500;
const MAX_HIDDEN_KEYS = 50;
/** Submits are charged by size: 1 unit per 4 KiB of body, at least 1. */
const SUBMIT_UNIT = 4096;
/** The storage-sign path class: every id the app mints (f_ + 12 chars) fits. */
const FORM_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
/** 015 forms_slug_format. */
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** ADR-067: the page's retry key, from crypto.randomUUID(). */
const SUBMIT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** ADR-058 defaults. Env overrides must be integers in range; anything else keeps the default. */
export const LIMITS = {
  ipOwner: intEnv('SUBMIT_RATE_IP_OWNER_MAX', 2000), // 4 KiB units / h, IP + form owner
  ip: intEnv('SUBMIT_RATE_IP_MAX', 10000), // 4 KiB units / h, IP
  pw: intEnv('UNLOCK_RATE_PW_MAX', 2000), // password attempts / 10 min, IP + owner
  pwIp: intEnv('UNLOCK_RATE_PW_IP_MAX', 10000), // password attempts / 10 min, IP
  failIp: intEnv('UNLOCK_RATE_FAIL_IP_MAX', 500), // misses / h, IP, all forms
  failForm: intEnv('UNLOCK_RATE_FAIL_FORM_MAX', 300), // misses / h, form, all IPs
  formMiss: intEnv('FORM_LOOKUP_MISS_MAX', 300), // distinct unknown slugs / 10 min, IP (ADR-061)
  clickIpOwner: intEnv('CLICK_RATE_IP_OWNER_MAX', 8000), // clicks / h, IP + form owner (ADR-080)
  clickIp: intEnv('CLICK_RATE_IP_MAX', 20000), // clicks / h, IP
};
console.info('[submitresponse] limits (ADR-058, ADR-061)', LIMITS);

/** The slug-miss window (ADR-061). Fixed, like every ADR-058 window. */
const LOOKUP_WINDOW_SEC = 600;

const TOO_LONG =
  'Your answers are too long to send. Please shorten the longest answer and try again.';

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

type SubmitMeta = {
  startedAt: string;
  completedAt: string;
  durationMs: number;
  questionsVisited: string[];
  hiddenFields: Record<string, unknown>;
  /** ADR-071: computed here from the published option scores, never taken from the request. */
  score?: number;
  /** ADR-064: computed here from the published schema, never taken from the request. */
  estimate?: ReturnType<typeof computeEstimateCore>;
};

type GateRow = {
  id: string;
  status: string;
  deleted_at: string | null;
  owner_id: string | null;
  fill_password_hash: string | null;
  has_schema: boolean;
  /** 019: past `closes_at` by the database clock. */
  closed: boolean | null;
  closed_message: string | null;
};

/** Copy for a closed form (ADR-063). The owner's own message, when set, is sent alongside. */
export const CLOSED_COPY = {
  date: 'This form is closed and isn’t taking responses anymore.',
  full: 'This form has all the responses it can take, so it’s closed now.',
} as const;

/** A file the answers name can't be claimed (ADR-067): expired, never uploaded, taken, or not this form's. */
export const FILES_COPY =
  'A file you added expired or didn’t finish uploading. Please remove it and add it again — your other answers are still here.';

/**
 * 400 for files (ADR-067). A page that sent a submitId reads JSON and goes back
 * to the first question named; an older page shows the body as sent, so it gets
 * the sentence alone.
 */
function filesResponse(c: Context, questions: unknown, json: boolean) {
  c.header('Cache-Control', 'no-store');
  if (!json) return c.text(FILES_COPY, 400);
  const named = (Array.isArray(questions) ? questions : [])
    .filter((q): q is string => typeof q === 'string')
    .slice(0, 50);
  return c.json({ error: FILES_COPY, reason: 'files', questions: named }, 400);
}

function closedResponse(c: Context, reason: 'date' | 'full', message: string | null) {
  c.header('Cache-Control', 'no-store');
  return c.json(
    { error: CLOSED_COPY[reason], reason, message: message || null },
    reason === 'date' ? 410 : 409,
  );
}

/**
 * A sign-up slot filled while the respondent was answering (ADR-066): 409 with
 * reason 'slot_full', the full slots (question id, slot value and label), and
 * every slot's spots left, so the page can send them back to pick again with
 * every other answer kept. Nothing was stored.
 */
function slotFullResponse(c: Context, schema: unknown, fullRaw: unknown, leftRaw: unknown) {
  const questions = (schema as { questions?: unknown } | null)?.questions;
  const byId = new Map<string, Record<string, unknown>>();
  if (Array.isArray(questions)) {
    for (const q of questions) if (isObj(q) && typeof q.id === 'string') byId.set(q.id, q);
  }
  const full: Array<{ question: string; slot: string; label: string }> = [];
  for (const f of Array.isArray(fullRaw) ? fullRaw.slice(0, 50) : []) {
    if (!isObj(f) || typeof f.question !== 'string' || typeof f.slot !== 'string') continue;
    const q = byId.get(f.question);
    const label = (q ? signupSlotsOf(q) : []).find((s) => s.value === f.slot)?.label ?? '';
    full.push({ question: f.question, slot: f.slot, label });
  }
  const named = full.find((f) => f.label)?.label;
  c.header('Cache-Control', 'no-store');
  return c.json(
    {
      error:
        full.length === 1 && named
          ? `${named} just filled up. Please pick another — your other answers are still here.`
          : 'A spot you picked just filled up. Please pick another — your other answers are still here.',
      reason: 'slot_full',
      full,
      ...(slotsLeftOf(leftRaw) ? { slotsLeft: slotsLeftOf(leftRaw) } : {}),
    },
    409,
  );
}

/** 017 lookup_public_form. owner_id and the hash never leave this Function. */
type LookupRow = {
  outcome: 'ok' | 'miss' | 'denied';
  retry_after_seconds: number;
  id: string;
  name: string;
  slug: string;
  owner_id: string | null;
  fill_password_hash: string | null;
  published_schema: unknown;
  /** 019, joined in the same statement: past the closing time / at the response cap. */
  closed_by_date: boolean | null;
  closed_full: boolean | null;
  closed_message: string | null;
  /** 020: spots left per sign-up question and slot, or null when the form has none. */
  slots_left: unknown;
};

type TryRow = {
  ok: boolean | null;
  denied: string | null;
  retry_after_seconds: number;
  published_schema: unknown;
};

// Every statement runs as the table owner, whose role has no ceiling (the Data API roles get
// 3 s / 8 s from pg_db_role_setting). Fail fast with a 503 instead of pinning a connection behind
// a slow plan or a stuck lock (audit 2026-10, ADR-071). Neon's proxy drops pg's statement_timeout
// / lock_timeout startup parameters and refuses `options` on a pooled endpoint, so the ceiling is
// SET on each new connection (checked on a branch: reaches the server on direct and pooled
// strings). query_timeout is the client-side backstop that holds whatever the pooler does.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  query_timeout: 10_000,
});
pool.on('connect', (client) => {
  void client
    .query('set statement_timeout = 8000; set lock_timeout = 4000')
    .catch((err: unknown) => console.warn('[pool] timeouts not set', String(err).slice(0, 120)));
});

const app = new Hono();
// One preflight per 2 h instead of one per POST; the 429 wait is readable.
app.use('*', cors({ origin: '*', exposeHeaders: ['Retry-After'], maxAge: 7200 }));

app.options('*', (c) => c.body(null, 204));

/**
 * Keep only answers whose key is a question in the published schema, each
 * clamped. File questions keep only this form's own storage refs (ADR-058).
 * Stops a respondent (or a bot with a form id) from storing arbitrary blobs
 * in someone else's table.
 */
function sanitizeAnswers(
  raw: Record<string, unknown>,
  schema: unknown,
  formId: string,
): Record<string, unknown> {
  const byId = new Map<string, Record<string, unknown>>();
  const questions = (schema as { questions?: unknown } | null)?.questions;
  if (Array.isArray(questions)) {
    for (const q of questions) {
      if (isObj(q) && typeof q.id === 'string') byId.set(q.id, q);
    }
  }
  const out: Record<string, unknown> = {};
  // Wave C (ADR-065): a ZIP typed on a location is checked against the published address areas.
  const ctx = { formId, zipAreas: formZipAreas(questions) };
  let n = 0;
  for (const [k, v] of Object.entries(raw)) {
    const q = byId.get(k);
    if (!q) continue;
    if (n >= MAX_ANSWER_KEYS) break;
    const c = q.type === 'file_upload' ? keepFileRefs(v, formId, q) : clampForQuestion(q, v, ctx);
    if (c === undefined) continue;
    out[k] = c;
    n += 1;
  }
  return out;
}

/**
 * Only the fields below survive. In particular a client-sent `estimate`
 * (ADR-064) and `score` (ADR-071) are dropped: the Function computes its own.
 */
function sanitizeMeta(raw: Record<string, unknown>): SubmitMeta {
  const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 64) : '');
  const visited = Array.isArray(raw.questionsVisited)
    ? raw.questionsVisited
        .filter((x): x is string => typeof x === 'string')
        .slice(0, MAX_VISITED)
        .map((x) => x.slice(0, 64))
    : [];
  const hidden: Record<string, unknown> = {};
  if (isObj(raw.hiddenFields)) {
    for (const [k, v] of Object.entries(raw.hiddenFields).slice(0, MAX_HIDDEN_KEYS)) {
      if (!isSafeKey(k)) continue;
      const t = typeof v === 'string' ? v.slice(0, 500) : clampText(v);
      if (t !== undefined) hidden[k.slice(0, 64)] = t;
    }
  }
  const dur = Number(raw.durationMs);
  return {
    startedAt: str(raw.startedAt),
    completedAt: str(raw.completedAt),
    durationMs: Number.isFinite(dur) && dur >= 0 ? Math.min(dur, 86_400_000) : 0,
    questionsVisited: visited,
    hiddenFields: hidden,
  };
}

/**
 * Honeypot drops (ADR-052, ADR-058) cost nothing and touch no DB. Logged at
 * most once per 10 s per isolate, with counts per form, so an autofill false
 * positive stays visible without a log line per bot request.
 */
let hpAt = 0;
let hpCounts = new Map<string, number>();
function noteHoneypot(formId: string): void {
  const k = hpCounts.has(formId) || hpCounts.size < 200 ? formId : '_other';
  hpCounts.set(k, (hpCounts.get(k) ?? 0) + 1);
  if (Date.now() - hpAt >= 10_000) {
    console.info('[submitresponse] honeypot drops', Object.fromEntries(hpCounts));
    hpCounts = new Map();
    hpAt = Date.now();
  }
}

const wrongPassword = (c: Context) => c.json({ error: 'wrong_password' }, 401);

// The close settings (019) ride the same statement: one join on the hit row, and a count only
// for a form with a cap (an index-only scan on submissions_form_live_idx).
const LOOKUP_SQL = `select l.outcome, l.retry_after_seconds, l.id, l.name, l.slug, l.owner_id,
    l.fill_password_hash, l.published_schema,
    (f.closes_at is not null and f.closes_at <= now()) as closed_by_date,
    case when f.max_responses is not null then
      (select count(*) from public.submissions s
        where s.form_id = f.id and s.deleted_at is null) >= f.max_responses
    end as closed_full,
    f.closed_message,
    case when f.signup_slots is not null then public.signup_left(f.id, f.signup_slots) end
      as slots_left
  from public.lookup_public_form($1, $2, $3, $4) l
  left join public.forms f on l.outcome = 'ok' and f.id = l.id`;

/**
 * Spots left as { questionId: { slotValue: left } } (020's signup_left), checked
 * before it goes out: whole numbers only. Undefined when the form has no slots.
 * Counts only — never who took a spot.
 */
export function slotsLeftOf(raw: unknown): Record<string, Record<string, number>> | undefined {
  if (!isObj(raw)) return undefined;
  const out: Record<string, Record<string, number>> = {};
  for (const [q, per] of Object.entries(raw).slice(0, 200)) {
    if (!isSafeKey(q) || !isObj(per)) continue;
    const row: Record<string, number> = {};
    for (const [slot, n] of Object.entries(per).slice(0, 50)) {
      if (isSafeKey(slot) && typeof n === 'number' && Number.isInteger(n) && n >= 0) row[slot] = n;
    }
    out[q] = row;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A looked-up form's closed state, or null while it takes responses. */
function closedState(r: LookupRow): { reason: 'date' | 'full'; message: string | null } | null {
  if (r.closed_by_date === true) return { reason: 'date', message: r.closed_message || null };
  if (r.closed_full === true) return { reason: 'full', message: r.closed_message || null };
  return null;
}

/**
 * One statement (017): refuse an IP that is over its miss budget, else read the
 * form, else charge one distinct miss. Throws on a malformed result (callers 503).
 */
async function lookupForm(slug: string, ip: string): Promise<LookupRow> {
  const r = (
    await pool.query<LookupRow>(LOOKUP_SQL, [
      slug,
      ip,
      ipMax(ip, LIMITS.formMiss),
      LOOKUP_WINDOW_SEC,
    ])
  ).rows[0];
  if (!r || !['ok', 'miss', 'denied'].includes(r.outcome)) throw new Error('lookup: bad result');
  if (r.outcome === 'ok' && (typeof r.id !== 'string' || typeof r.slug !== 'string')) {
    throw new Error('lookup: bad row');
  }
  return r;
}

/**
 * Over the miss budget (ADR-061). Starts with "Too many" so every client,
 * including cached pre-8b bundles on the unlock path, shows it as sent.
 */
function lookupDenied(c: Context, retryAfterSeconds: unknown) {
  const wait = Math.max(1, Number(retryAfterSeconds) || 60);
  c.header('Retry-After', String(wait));
  c.header('Cache-Control', 'no-store');
  return c.json(
    {
      error: `Too many links to forms that don’t exist were opened from this network, so forms are paused here for ${aboutMinutes(wait)}. Please try again then, or switch to mobile data.`,
      reason: 'lookup',
      retryAfterSeconds: wait,
    },
    429,
  );
}

const notFound = (c: Context) => {
  c.header('Cache-Control', 'no-store');
  return c.json({ error: 'not_found' }, 404);
};

/**
 * `GET ?op=form&slug=` (ADR-061). A GET with no custom headers is a CORS
 * "simple" request: no preflight, so a first-time QR scan is ONE round trip
 * (it was a token, a preflight and the RPC). Answers exactly what
 * get_form_by_slug answered, with the published title instead of the live name.
 */
app.get('/', async (c) => {
  if (c.req.query('op') !== 'form') return c.text('Not found', 404);
  // `part=slots`: only the spots left (ADR-066), for a page refreshing its counts. Same statement.
  const slotsOnly = c.req.query('part') === 'slots';
  const slug = (c.req.query('slug') ?? '').trim();
  // 015's slug format: anything else can't be a form. Free, no DB, same 404.
  if (!slug || slug.length > 64 || !SLUG_RE.test(slug)) return notFound(c);
  if (!process.env.DATABASE_URL) return c.text('Server misconfigured', 500);

  const ip = clientIp((n) => c.req.header(n));
  let r: LookupRow;
  try {
    r = await lookupForm(slug, ip);
  } catch (err) {
    console.error('[submitresponse] form lookup failed', err);
    c.header('Cache-Control', 'no-store');
    return c.text('Temporarily unavailable', 503);
  }
  if (r.outcome === 'denied') return lookupDenied(c, r.retry_after_seconds);
  if (r.outcome !== 'ok') return notFound(c);
  const locked = r.fill_password_hash != null;
  if (!locked && !r.published_schema) return notFound(c);
  c.header('Cache-Control', 'no-store');
  // Closed (ADR-063): the page shows "closed" instead of the form, so no schema goes out.
  const closed = closedState(r);
  // Spots left go out with the schema only: never for a locked form before its unlock.
  const slotsLeft = locked || closed ? undefined : slotsLeftOf(r.slots_left);
  if (slotsOnly) {
    return c.json({
      id: r.id,
      locked,
      ...(closed ? { closed } : {}),
      ...(slotsLeft ? { slotsLeft } : {}),
    });
  }
  return c.json({
    id: r.id,
    name: r.name,
    slug: r.slug,
    locked,
    schema: locked || closed ? null : r.published_schema,
    ...(closed ? { closed } : {}),
    ...(slotsLeft ? { slotsLeft } : {}),
  });
});

const UNLOCK_COPY: Record<'pw' | 'fail_ip' | 'fail_form', (wait: string) => string> = {
  pw: (w) =>
    `Too many password attempts from this network right now. Please wait ${w}, or try from another network (for example mobile data).`,
  fail_ip: (w) =>
    `Too many wrong passwords from this network. Check the password with whoever shared the form, or try again in ${w}.`,
  fail_form: (w) =>
    `Too many wrong passwords for this form right now. Check the password with whoever shared it, then try again in ${w}.`,
};

/**
 * Unlock a password-locked form (ADR-043, counted per ADR-058). Unlocked forms
 * and token reloads are free. The slug lookup is the same throttled statement
 * as op=form (ADR-061): an unknown slug charges one distinct miss, and an IP
 * over its miss budget is refused before anything else, or unlock would be a
 * second slug oracle. A password guess is ONE statement (try_fill_password):
 * miss ceilings, CPU guard, bcrypt and the count commit together, and any error
 * answers exactly like a wrong password.
 */
async function handleUnlock(c: Context, body: Record<string, unknown>) {
  const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
  const password = typeof body.password === 'string' ? body.password.trim().normalize('NFC') : '';
  if (
    !slug ||
    slug.length > 64 ||
    !SLUG_RE.test(slug) ||
    (body.password !== undefined && typeof body.password !== 'string') ||
    (body.token !== undefined && typeof body.token !== 'string') ||
    // bcrypt only reads 72 bytes — refuse longer before it reaches crypt().
    Buffer.byteLength(password, 'utf8') > 72
  ) {
    return wrongPassword(c);
  }

  const ip = clientIp((n) => c.req.header(n));
  let form: LookupRow;
  try {
    // The schema only leaves this statement for forms that are not locked.
    form = await lookupForm(slug, ip);
  } catch (err) {
    console.error('[submitresponse] unlock lookup failed', err);
    return c.text('Temporarily unavailable', 503);
  }
  if (form.outcome === 'denied') return lookupDenied(c, form.retry_after_seconds);
  // Same answer as a wrong password: no "which slugs are locked" oracle.
  if (form.outcome !== 'ok') return wrongPassword(c);
  // The published title, never the live forms.name (017).
  const base = { id: form.id, name: form.name, slug: form.slug };

  // Closed (ADR-063): nothing to unlock. Same answer as the lookup gives.
  const closed = closedState(form);
  if (closed) {
    c.header('Cache-Control', 'no-store');
    return c.json({ ...base, locked: form.fill_password_hash != null, schema: null, closed });
  }

  // Spots left (ADR-066), from the same statement; sent only alongside the schema.
  const slotsLeft = slotsLeftOf(form.slots_left);
  const withSlots = slotsLeft ? { slotsLeft } : {};

  // Lock was removed since the gate rendered — just hand over the form.
  if (!form.fill_password_hash) {
    return c.json({ ...base, locked: false, schema: form.published_schema, ...withSlots });
  }
  const hash = form.fill_password_hash;

  // Tab reload with this tab's token: free, no bcrypt, no rate row.
  if (isValidUnlockToken(form.id, hash, body.token)) {
    let schema: unknown;
    try {
      schema = (
        await pool.query<{ published_schema: unknown }>(
          'select published_schema from public.forms where id = $1',
          [form.id],
        )
      ).rows[0]?.published_schema;
    } catch (err) {
      console.error('[submitresponse] unlock schema read failed', err);
      return c.text('Temporarily unavailable', 503);
    }
    return schema
      ? c.json({
          ...base,
          locked: true,
          schema,
          unlockToken: fillUnlockToken(form.id, hash),
          ...withSlots,
        })
      : wrongPassword(c);
  }
  if (!password) return wrongPassword(c);

  let r: TryRow | undefined;
  try {
    r = (
      await pool.query<TryRow>(
        `select t.ok, t.denied, t.retry_after_seconds,
                (select f.published_schema from public.forms f where t.ok and f.id = $5) as published_schema
           from public.try_fill_password($1, $2, $3, $4, $5, $6, $7, $8, $9) t`,
        [
          hash,
          password,
          ip,
          ownerKey(form.owner_id),
          form.id,
          ipMax(ip, LIMITS.pw),
          ipMax(ip, LIMITS.pwIp),
          ipMax(ip, LIMITS.failIp),
          LIMITS.failForm,
        ],
      )
    ).rows[0];
  } catch (err) {
    console.error('[submitresponse] unlock check failed', err);
    // A guess may have run: never answer differently from a wrong password.
    return wrongPassword(c);
  }
  if (!r) return wrongPassword(c);
  if (r.denied) {
    const copy = UNLOCK_COPY[r.denied as keyof typeof UNLOCK_COPY] ?? UNLOCK_COPY.pw;
    const wait = Math.max(1, Number(r.retry_after_seconds) || 60);
    c.header('Retry-After', String(wait));
    return c.json(
      { error: copy(aboutMinutes(wait)), reason: r.denied, retryAfterSeconds: wait },
      429,
    );
  }
  if (r.ok !== true || !r.published_schema) return wrongPassword(c);
  return c.json({
    ...base,
    locked: true,
    schema: r.published_schema,
    unlockToken: fillUnlockToken(form.id, hash),
    ...withSlots,
  });
}

/**
 * Record one outbound phrase-link click (ADR-080). Shape checks first (no DB),
 * then the published form, lock, schema allow-list, then one all-or-nothing
 * rate statement, then the insert. A bad payload writes nothing. Respondents
 * never see a tracking error: the page fires this in the background.
 */
async function handleClick(c: Context, body: Record<string, unknown>) {
  const formId = body.formId;
  const url = normalizeClickUrl(body.url);
  const label = clampClickLabel(body.label);
  if (
    !isFormId(formId) ||
    !url ||
    (body.label !== undefined && typeof body.label !== 'string') ||
    (body.unlockToken !== undefined && typeof body.unlockToken !== 'string')
  ) {
    return c.text('Missing fields', 400);
  }

  type ClickGate = {
    id: string;
    status: string;
    deleted_at: string | null;
    owner_id: string | null;
    fill_password_hash: string | null;
    published_schema: unknown;
  };
  let form: ClickGate | undefined;
  try {
    form = (
      await pool.query<ClickGate>(
        `select id, status, deleted_at, owner_id, fill_password_hash, published_schema
           from public.forms where id = $1`,
        [formId],
      )
    ).rows[0];
  } catch (err) {
    console.error('[submitresponse] click lookup failed', err);
    return c.text('Temporarily unavailable', 503);
  }
  if (!form || form.deleted_at || form.status !== 'published' || form.published_schema == null) {
    return c.text('Form not available', 404);
  }
  if (
    form.fill_password_hash &&
    !isValidUnlockToken(form.id, form.fill_password_hash, body.unlockToken)
  ) {
    return c.json({ error: 'locked' }, 401);
  }
  if (!schemaHasHref(form.published_schema, url)) {
    return c.text('Unknown link', 400);
  }

  const ip = clientIp((n) => c.req.header(n));
  try {
    const verdict = await charge(pool, [
      {
        key: `click:ipo:${ip}:${ownerKey(form.owner_id)}`,
        win: 3600,
        max: ipMax(ip, LIMITS.clickIpOwner),
      },
      { key: `click:ip:${ip}`, win: 3600, max: ipMax(ip, LIMITS.clickIp) },
    ]);
    if (!verdict.ok) {
      c.header('Retry-After', String(verdict.retryAfter));
      c.header('Cache-Control', 'no-store');
      return c.json({ error: 'rate_limited', retryAfterSeconds: verdict.retryAfter }, 429);
    }
  } catch (err) {
    console.error('[submitresponse] click rate failed', err);
    return c.text('Temporarily unavailable', 503);
  }

  try {
    await pool.query(
      `insert into public.form_link_clicks (form_id, url, label) values ($1, $2, $3)`,
      [form.id, url, label],
    );
  } catch (err) {
    console.error('[submitresponse] click insert failed', err);
    return c.text('Temporarily unavailable', 503);
  }
  c.header('Cache-Control', 'no-store');
  return c.body(null, 204);
}

app.post(
  '/',
  // Counted in bytes, chunked bodies included, before anything is parsed.
  bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.text(TOO_LONG, 413) }),
  async (c) => {
    if (!process.env.DATABASE_URL) {
      return c.text('Server misconfigured', 500);
    }

    let text: string;
    let body: unknown;
    try {
      text = await c.req.text();
      body = JSON.parse(text);
    } catch {
      return c.text('Invalid JSON', 400);
    }
    const bodyBytes = Buffer.byteLength(text, 'utf8');
    if (bodyBytes > MAX_BODY_BYTES) return c.text(TOO_LONG, 413);
    if (!isObj(body)) return c.text('Invalid JSON', 400);

    if (body.op === 'unlock') return handleUnlock(c, body);
    if (body.op === 'click') return handleClick(c, body);

    const { formId, answers, meta, unlockToken, submitId } = body;
    if (
      typeof formId !== 'string' ||
      !FORM_ID_RE.test(formId) ||
      !isObj(answers) ||
      !isObj(meta) ||
      (unlockToken !== undefined && typeof unlockToken !== 'string') ||
      (submitId !== undefined && (typeof submitId !== 'string' || !SUBMIT_ID_RE.test(submitId)))
    ) {
      return c.text('Missing fields', 400);
    }

    // Honeypot hit (ADR-052): same thanks screen, nothing stored, nothing charged.
    if (isObj(meta.hiddenFields) && meta.hiddenFields._hp) {
      noteHoneypot(formId);
      return c.json({ id: 'ignored' });
    }

    // Gate: never reads the schema, so a refused request moves no answers-sized data.
    let form: GateRow | undefined;
    try {
      form = (
        await pool.query<GateRow>(
          `select id, status, deleted_at, owner_id, fill_password_hash,
                  published_schema is not null as has_schema,
                  (closes_at is not null and closes_at <= now()) as closed,
                  closed_message
             from public.forms where id = $1`,
          [formId],
        )
      ).rows[0];
    } catch (err) {
      console.error('[submitresponse] form lookup failed', err);
      return c.text('Temporarily unavailable', 503);
    }
    if (!form || form.deleted_at || form.status !== 'published' || !form.has_schema) {
      return c.text('Form not available', 404);
    }

    // Past its closing time (ADR-063): refused before any charge, like every other gate refusal.
    if (form.closed === true) return closedResponse(c, 'date', form.closed_message);

    // Locked form (ADR-043): no valid unlock token, no submission.
    if (
      form.fill_password_hash &&
      !isValidUnlockToken(form.id, form.fill_password_hash, unlockToken)
    ) {
      return c.json({ error: 'locked' }, 401);
    }

    // IP + form owner, with a whole-IP backstop 5x larger (ADR-058). Fail closed.
    const ip = clientIp((n) => c.req.header(n));
    const cost = units(bodyBytes, SUBMIT_UNIT);
    const buckets: Bucket[] = [
      {
        key: `sub:ipowner:${ip}:${ownerKey(form.owner_id)}`,
        win: 3600,
        max: ipMax(ip, LIMITS.ipOwner),
        cost,
      },
      { key: `sub:ip:${ip}`, win: 3600, max: ipMax(ip, LIMITS.ip), cost },
    ];
    let v: Awaited<ReturnType<typeof charge>>;
    try {
      v = await charge(pool, buckets, form.id);
    } catch (err) {
      console.error('[submitresponse] rate limit check failed', err);
      return c.text('Temporarily unavailable', 503);
    }
    if (!v.ok) {
      c.header('Retry-After', String(v.retryAfter));
      return c.json(
        {
          error: `Too many responses from this network right now. Please wait ${aboutMinutes(v.retryAfter)}, or try from another network (for example mobile data).`,
          retryAfterSeconds: v.retryAfter,
        },
        429,
      );
    }
    // Unpublished between the gate and the charge.
    if (!v.schema) return c.text('Form not available', 404);

    // ADR-067: another form's file in a file answer is refused, not dropped.
    const foreign = foreignRefQuestions(answers, v.schema, form.id);
    if (foreign.length) return filesResponse(c, foreign, submitId !== undefined);

    const clean = sanitizeAnswers(answers, v.schema, form.id);
    const files = fileClaimsOf(clean, form.id);
    const cleanMeta = sanitizeMeta(meta);
    // Instant estimate (ADR-064): the server's own figure, from the published
    // prices and the answers it kept — what the owner reads can't be forged.
    const estimate = computeEstimateCore(v.schema, clean);
    if (estimate) cleanMeta.estimate = estimate;
    // Quiz score (ADR-071): likewise the server's own sum, from the published option scores.
    cleanMeta.score = computeScoreCore(v.schema, clean);

    const submissionId = `s_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let stored:
      | {
          outcome?: unknown;
          closed_message?: unknown;
          full_slots?: unknown;
          slots_left?: unknown;
          bad_questions?: unknown;
          stored_id?: unknown;
        }
      | undefined;
    try {
      // 019: refuses a closed form, and counts under a per-form lock when a cap is set.
      // 020: under the same lock, takes each sign-up spot or refuses the full ones.
      // 021: first checks and locks every file key, and a retry key returns the stored response.
      stored = (
        await pool.query(
          `select i.outcome, i.closed_message, i.full_slots, i.slots_left, i.bad_questions, i.stored_id
             from public.insert_public_submission($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::uuid) i`,
          [
            submissionId,
            form.id,
            JSON.stringify(clean),
            JSON.stringify(cleanMeta),
            JSON.stringify(files),
            submitId ?? null,
          ],
        )
      ).rows[0] as typeof stored;
    } catch (err) {
      console.error('[submitresponse] insert failed', err);
      return c.text('Could not save your response. Please try again.', 500);
    }
    if (stored?.outcome === 'bad_files') {
      return filesResponse(c, stored.bad_questions, submitId !== undefined);
    }
    const message = typeof stored?.closed_message === 'string' ? stored.closed_message : null;
    if (stored?.outcome === 'slot_full') {
      return slotFullResponse(c, v.schema, stored.full_slots, stored.slots_left);
    }
    if (stored?.outcome === 'full') return closedResponse(c, 'full', message);
    if (stored?.outcome === 'closed') return closedResponse(c, 'date', message);
    if (stored?.outcome === 'gone') return c.text('Form not available', 404);
    if (stored?.outcome !== 'ok') {
      console.error('[submitresponse] insert: unexpected outcome', stored?.outcome);
      return c.text('Could not save your response. Please try again.', 500);
    }

    // Responses live in the app only (ADR-047): no email leaves this Function.
    // A retry gets the id of the response its first attempt stored (ADR-067).
    return c.json({
      id:
        typeof stored.stored_id === 'string' && stored.stored_id ? stored.stored_id : submissionId,
    });
  },
);

export default app;
