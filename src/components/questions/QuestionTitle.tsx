'use client';

import { RichText } from '../RichText.js';

/** Question heading. `data-slate-copy` lets the studio style a highlight. */
export function QuestionTitle({
  id,
  text,
  className = 'slate-title',
}: {
  id?: string;
  text: string;
  className?: string;
}) {
  return (
    <h1 id={id} className={className} data-slate-copy="title">
      <RichText text={text} />
    </h1>
  );
}
