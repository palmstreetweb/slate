'use client';

import type { LegalQuestion } from '@/types/Question.js';

type Props = {
  /** The consent question that was declined. */
  question: LegalQuestion;
};

/**
 * Where the form ends when a Legal / Consent question is declined: no further
 * questions and nothing sent. Back (top bar) returns to the question.
 */
export function DeclinedScreen({ question }: Props) {
  return (
    <div className="slate-thanks slate-declined" data-question-id={question.id}>
      <h1 className="slate-title">Thanks for your time.</h1>
      <p className="slate-subtitle">
        You chose not to take part, so nothing was sent. Changed your mind? Go back to accept.
      </p>
    </div>
  );
}
