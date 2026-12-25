'use client';

/**
 * Renders marked copy (`src/logic/richText.ts`). Unmarked strings stay a
 * plain text node so existing snapshots and layout do not change.
 */

import { classFor, hasMarks, parseRuns } from '@/logic/richText.js';

export function RichText({ text }: { text: string }) {
  if (!text.includes('[[')) return text;
  const runs = parseRuns(text);
  if (runs.every((run) => !hasMarks(run.marks))) {
    return runs.map((run) => run.text).join('');
  }
  return runs.map((run, i) => {
    const cls = classFor(run.marks);
    if (!cls) return run.text;
    const href = run.marks.href;
    if (!href)
      return (
        <span key={i} className={cls}>
          {run.text}
        </span>
      );
    const web = href.startsWith('http');
    return (
      <a
        key={i}
        className={cls}
        href={href}
        target={web ? '_blank' : undefined}
        rel={web ? 'noopener noreferrer' : undefined}
      >
        {run.text}
      </a>
    );
  });
}
