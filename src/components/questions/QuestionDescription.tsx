'use client';

/**
 * The question's description (`Visibility.description`): a line or a paragraph
 * under the title, so a long scenario needn't be the title.
 */
export function QuestionDescription({ text }: { text: string | undefined }) {
  if (!text?.trim()) return null;
  return <p className="slate-subtitle slate-q-desc">{text}</p>;
}
