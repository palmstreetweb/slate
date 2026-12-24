'use client';

import { RichText } from './RichText.js';

/** A styled phrase of form copy the studio can highlight. */
export function CopyLabel({ text, copy }: { text: string; copy: string }) {
  return (
    <span data-slate-copy={copy}>
      <RichText text={text} />
    </span>
  );
}
