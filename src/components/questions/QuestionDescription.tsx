'use client';

/**
 * The question's description (`Visibility.description`): a line or a paragraph
 * under the title, so a long scenario needn't be the title.
 */

import { RichText } from '../RichText.js';

export function QuestionDescription({ text }: { text: string | undefined }) {
  if (!text?.trim()) return null;
  return (
    <p className="slate-subtitle slate-q-desc" data-slate-copy="description">
      <RichText text={text} />
    </p>
  );
}
