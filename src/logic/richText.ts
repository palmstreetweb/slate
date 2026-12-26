/**
 * Phrase styling for form copy (ADR-078).
 *
 * Marks live in the same strings as the words, so old forms stay plain text:
 *
 *   Choose [[d=sweep:all that apply]] first.
 *   [[b,c:Read this]] before you continue.
 *
 * Flags: b bold, i italic, u underline, s strike, c accent color,
 * d=sweep|center|double|marker|circle|box|scribble|jagged, t=fast|slow,
 * h= a percent-encoded http(s), mailto, or tel address.
 * Unknown marks stay literal.
 */

export type DrawId =
  | 'sweep'
  | 'center'
  | 'double'
  | 'marker'
  | 'circle'
  | 'box'
  | 'scribble'
  | 'jagged';
export type DrawTime = 'fast' | 'medium' | 'slow';

export type Marks = {
  bold?: true;
  italic?: true;
  underline?: true;
  strike?: true;
  accent?: true;
  draw?: DrawId;
  time?: DrawTime;
  href?: string;
};

export type Run = { text: string; marks: Marks };

export type MarkAction = keyof Marks | DrawId | DrawTime | 'clear';

const MARK_RE = /\[\[([^[\]]+?):((?:(?!\]\]).)+)\]\]/g;
const SCHEME_RE = /^([a-z][a-z\d+-]*):/i;
const MAIL_RE = /^mailto:[^\s<>]+@[^\s<>]+$/i;
const TEL_RE = /^tel:\+?[\d().\s-]{3,}$/i
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DRAW_RE = /^(sweep|center|double|marker|circle|box|scribble|jagged)$/;
const TIME_RE = /^(fast|medium|slow)$/;

const isDraw = (value: string): value is DrawId => DRAW_RE.test(value);
const isTime = (value: string): value is DrawTime => TIME_RE.test(value);
const SIMPLE = { b: 'bold', i: 'italic', u: 'underline', s: 'strike', c: 'accent' } as const;

function webHref(raw: string): string | null {
  try {
    const u = new URL(raw);
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) return null;
    return u.href;
  } catch {
    return null;
  }
}

/** Safe phrase URL, or null. Bare domains get https://. */
export function normalizePhraseHref(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  const scheme = SCHEME_RE.exec(t)?.[1]?.toLowerCase();
  if (scheme === 'mailto') return MAIL_RE.test(t) ? t : null;
  if (scheme === 'tel') return TEL_RE.test(t) ? t.replace(/\s+/g, '') : null;
  if (scheme === 'http' || scheme === 'https') return webHref(t);
  if (scheme) return null;
  if (EMAIL_RE.test(t)) return `mailto:${t}`;
  if (
    /\s/.test(t) ||
    t.startsWith('/') ||
    t.startsWith('?') ||
    t.startsWith('#') ||
    !t.includes('.')
  ) {
    return null;
  }
  return webHref(`https://${t.replace(/^\/+/, '')}`);
}

function readHref(raw: string): string | null {
  try {
    const t = decodeURIComponent(raw).trim();
    if (/^https?:\/\/[^/?#\s]+/i.test(t)) return t;
    return MAIL_RE.test(t) || /^tel:\+?[\d().-]{3,}$/i.test(t) ? t : null;
  } catch {
    return null;
  }
}

function parseFlags(raw: string): Marks | null {
  const marks: Marks = {};
  for (const part of raw.split(',')) {
    const simple = SIMPLE[part as keyof typeof SIMPLE];
    if (simple) marks[simple] = true;
    else if (part === 'd=wave') marks.draw = 'sweep';
    else if (part.startsWith('d=') && DRAW_RE.test(part.slice(2)))
      marks.draw = part.slice(2) as DrawId;
    else if (part.startsWith('t=') && TIME_RE.test(part.slice(2)))
      marks.time = part.slice(2) as DrawTime;
    else if (part.startsWith('h=')) {
      const href = readHref(part.slice(2));
      if (href) marks.href = href;
    } else return null;
  }
  if (marks.draw) delete marks.underline;
  if (!marks.draw) delete marks.time;
  if (marks.time === 'medium') delete marks.time;
  if (Object.keys(marks).length) return marks;
  return raw.split(',').every((part) => part.startsWith('h=')) ? marks : null;
}

function flagsOf(marks: Marks): string {
  const flags: string[] = [];
  if (marks.bold) flags.push('b');
  if (marks.italic) flags.push('i');
  if (marks.underline && !marks.draw) flags.push('u');
  if (marks.strike) flags.push('s');
  if (marks.accent) flags.push('c');
  if (marks.draw) flags.push(`d=${marks.draw}`);
  if (marks.draw && marks.time && marks.time !== 'medium') flags.push(`t=${marks.time}`);
  if (marks.href) flags.push(`h=${encodeURIComponent(marks.href)}`);
  return flags.join(',');
}

export function marksKey(marks: Marks): string {
  return flagsOf(marks);
}

export function hasMarks(marks: Marks): boolean {
  return Boolean(
    marks.bold ||
    marks.italic ||
    marks.underline ||
    marks.strike ||
    marks.accent ||
    marks.draw ||
    marks.href,
  );
}

export function classFor(marks: Marks): string {
  if (!hasMarks(marks)) return '';
  const classes = ['slate-em'];
  if (marks.bold) classes.push('slate-em--bold');
  if (marks.italic) classes.push('slate-em--italic');
  if (marks.underline && !marks.draw) classes.push('slate-em--underline');
  if (marks.strike) classes.push('slate-em--strike');
  if (marks.accent) classes.push('slate-em--accent');
  if (marks.draw) classes.push('slate-em--draw', `slate-em--draw-${marks.draw}`);
  if (marks.draw && marks.time) classes.push(`slate-em--time-${marks.time}`);
  return classes.join(' ');
}

function sameMarks(a: Marks, b: Marks): boolean {
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.strike === b.strike &&
    a.accent === b.accent &&
    a.draw === b.draw &&
    a.time === b.time &&
    a.href === b.href
  );
}

export function mergeRuns(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const last = out[out.length - 1];
    if (last && sameMarks(last.marks, run.marks)) last.text += run.text;
    else out.push({ text: run.text, marks: { ...run.marks } });
  }
  return out.length ? out : [{ text: '', marks: {} }];
}

export function parseRuns(input: string): Run[] {
  if (!input.includes('[[')) return [{ text: input, marks: {} }];
  const runs: Run[] = [];
  let cursor = 0;
  MARK_RE.lastIndex = 0;
  let match = MARK_RE.exec(input);
  while (match) {
    const marks = parseFlags(match[1] ?? '');
    if (!marks) {
      match = MARK_RE.exec(input);
      continue;
    }
    if (match.index > cursor) runs.push({ text: input.slice(cursor, match.index), marks: {} });
    runs.push({ text: match[2] ?? '', marks });
    cursor = match.index + match[0].length;
    match = MARK_RE.exec(input);
  }
  if (cursor < input.length) runs.push({ text: input.slice(cursor), marks: {} });
  return mergeRuns(runs);
}

export function serializeRuns(runs: Run[]): string {
  return mergeRuns(runs)
    .map((run) => {
      const flags = flagsOf(run.marks);
      if (!flags || run.text.includes(']]')) return run.text;
      return `[[${flags}:${run.text}]]`;
    })
    .join('');
}

/** Visible words, with every mark removed. */
export function plainText(input: string): string {
  if (!input.includes('[[')) return input;
  return parseRuns(input)
    .map((run) => run.text)
    .join('');
}

export function toggleMark(marks: Marks, action: MarkAction): Marks {
  if (action === 'clear') return {};
  const next = { ...marks };
  if (isDraw(action)) {
    if (next.draw === action) {
      delete next.draw;
      delete next.time;
    } else next.draw = action;
    if (next.draw) delete next.underline;
    return next;
  }
  if (isTime(action)) {
    if (!next.draw) next.draw = 'sweep';
    if (action === 'medium') delete next.time;
    else next.time = action;
    delete next.underline;
    return next;
  }
  if (action === 'draw' || action === 'time' || action === 'href') return next;
  if (next[action]) delete next[action];
  else next[action] = true;
  if (action === 'underline' && next.underline) {
    delete next.draw;
    delete next.time;
  }
  return next;
}

export function marksInRange(input: string, start: number, end: number): Marks {
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  let cursor = 0;
  let seen: Marks | null = null;
  for (const run of parseRuns(input)) {
    const runStart = cursor;
    const runEnd = cursor + run.text.length;
    cursor = runEnd;
    if (runEnd <= from || runStart >= to) continue;
    if (!seen) seen = { ...run.marks };
    else {
      if (!run.marks.bold) delete seen.bold;
      if (!run.marks.italic) delete seen.italic;
      if (!run.marks.underline) delete seen.underline;
      if (!run.marks.strike) delete seen.strike;
      if (!run.marks.accent) delete seen.accent;
      if (seen.draw !== run.marks.draw) delete seen.draw;
      if (seen.time !== run.marks.time) delete seen.time;
      if (seen.href !== run.marks.href) delete seen.href;
    }
  }
  return seen ?? {};
}

/** Apply or toggle a mark on a plain-text range of a marked string. */
export function applyMark(input: string, start: number, end: number, action: MarkAction): string {
  if (start === end) return input;
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  const next: Run[] = [];
  let cursor = 0;
  for (const run of parseRuns(input)) {
    const runStart = cursor;
    const runEnd = cursor + run.text.length;
    cursor = runEnd;
    if (runEnd <= from || runStart >= to) {
      next.push(run);
      continue;
    }
    const left = Math.max(0, from - runStart);
    const right = Math.min(run.text.length, to - runStart);
    if (left > 0) next.push({ text: run.text.slice(0, left), marks: run.marks });
    next.push({ text: run.text.slice(left, right), marks: toggleMark(run.marks, action) });
    if (right < run.text.length) next.push({ text: run.text.slice(right), marks: run.marks });
  }
  return serializeRuns(next);
}

/** Set or clear a hyperlink on a plain-text range, keeping other marks. */
export function applyHref(input: string, start: number, end: number, href: string | null): string {
  if (start === end) return input;
  const safe = href ? normalizePhraseHref(href) : null;
  if (href && !safe) return input;
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  const next: Run[] = [];
  let cursor = 0;
  for (const run of parseRuns(input)) {
    const runStart = cursor;
    const runEnd = cursor + run.text.length;
    cursor = runEnd;
    if (runEnd <= from || runStart >= to) {
      next.push(run);
      continue;
    }
    const left = Math.max(0, from - runStart);
    const right = Math.min(run.text.length, to - runStart);
    if (left > 0) next.push({ text: run.text.slice(0, left), marks: run.marks });
    const marks = { ...run.marks };
    if (safe) marks.href = safe;
    else delete marks.href;
    next.push({ text: run.text.slice(left, right), marks });
    if (right < run.text.length) next.push({ text: run.text.slice(right), marks: run.marks });
  }
  return serializeRuns(next);
}

/** Drop unsafe phrase links and keep the words, for untrusted schemas. */
export function sanitizePhraseLinks(input: string): string {
  if (!input.includes('[[')) return input;
  return serializeRuns(parseRuns(input));
}

/**
 * Keep marks whose phrases still appear, in order, after the owner edits the
 * plain words in the inspector.
 */
export function reattachMarks(oldMarked: string, newPlain: string): string {
  if (plainText(oldMarked) === newPlain) return oldMarked;
  const ranges: Array<{ start: number; end: number; marks: Marks }> = [];
  let cursor = 0;
  for (const run of parseRuns(oldMarked)) {
    if (!hasMarks(run.marks) || !run.text) continue;
    const idx = newPlain.indexOf(run.text, cursor);
    if (idx < 0) continue;
    ranges.push({ start: idx, end: idx + run.text.length, marks: run.marks });
    cursor = idx + run.text.length;
  }
  if (!ranges.length) return newPlain;
  const runs: Run[] = [];
  let at = 0;
  for (const range of ranges) {
    if (range.start > at) runs.push({ text: newPlain.slice(at, range.start), marks: {} });
    runs.push({ text: newPlain.slice(range.start, range.end), marks: range.marks });
    at = range.end;
  }
  if (at < newPlain.length) runs.push({ text: newPlain.slice(at), marks: {} });
  return serializeRuns(runs);
}
