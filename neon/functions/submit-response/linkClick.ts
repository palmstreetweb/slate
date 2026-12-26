/**
 * Outbound phrase-link clicks (ADR-080). Shared by the submit Function:
 * scheme checks, schema allow-list, and label clamp. Copied nowhere else.
 */

const FORM_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
const MARK_RE = /\[\[([^[\]]+?):((?:(?!\]\]).)+)\]\]/g;
const MAIL_RE = /^mailto:[^\s<>]+@[^\s<>]+$/i;
const TEL_RE = /^tel:\+?[\d().-]{3,}$/i;
const MAX_URL = 2048;
const MAX_LABEL = 200;

export function isFormId(value: unknown): value is string {
  return typeof value === 'string' && FORM_ID_RE.test(value);
}

/** Safe phrase URL, or null. Matches the engine's rendered hrefs. */
export function normalizeClickUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.trim();
  if (!t || t.length > MAX_URL) return null;
  const lower = t.toLowerCase();
  if (lower.startsWith('mailto:')) return MAIL_RE.test(t) ? t : null;
  if (lower.startsWith('tel:')) {
    const compact = t.replace(/\s+/g, '');
    return TEL_RE.test(compact) ? compact : null;
  }
  if (lower.startsWith('https://') || lower.startsWith('http://')) {
    try {
      const u = new URL(t);
      if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) return null;
      return t;
    } catch {
      return null;
    }
  }
  return null;
}

export function clampClickLabel(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = '';
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    if (code >= 32 && code !== 127) cleaned += ch;
  }
  const t = cleaned.trim().slice(0, MAX_LABEL);
  return t || null;
}

function hrefFromMark(flags: string): string | null {
  for (const part of flags.split(',')) {
    if (!part.startsWith('h=')) continue;
    try {
      return normalizeClickUrl(decodeURIComponent(part.slice(2)));
    } catch {
      return null;
    }
  }
  return null;
}

function walk(value: unknown, into: Set<string>): void {
  if (typeof value === 'string') {
    if (!value.includes('[[')) return;
    MARK_RE.lastIndex = 0;
    for (const m of value.matchAll(MARK_RE)) {
      const href = hrefFromMark(m[1] ?? '');
      if (href) into.add(href);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) walk(item, into);
    return;
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) walk(item, into);
  }
}

/** Every phrase-link href in a published schema. */
export function hrefsInSchema(schema: unknown): Set<string> {
  const into = new Set<string>();
  walk(schema, into);
  return into;
}

function urlKeys(url: string): string[] {
  const keys = [url];
  if (url.startsWith('http://') || url.startsWith('https://')) {
    try {
      const href = new URL(url).href;
      if (href !== url) keys.push(href);
      if (href.endsWith('/') && href !== url) keys.push(href.slice(0, -1));
    } catch {
      /* already validated */
    }
  }
  return keys;
}

/** True when `url` is a phrase link on this published schema. */
export function schemaHasHref(schema: unknown, url: string): boolean {
  const allowed = hrefsInSchema(schema);
  if (allowed.has(url)) return true;
  const wanted = new Set(urlKeys(url));
  for (const href of allowed) {
    if (wanted.has(href)) return true;
    for (const key of urlKeys(href)) {
      if (wanted.has(key)) return true;
    }
  }
  return false;
}
