'use client';

import type { StatementQuestion } from '@/types/Question.js';
import { RichText } from '../RichText.js';
import { QuestionTitle } from './QuestionTitle.js';

type Props = {
  question: StatementQuestion;
  advance: () => void;
  stepBadge: number;
  totalSteps: number;
};

export function StatementScreen({ question, advance }: Props) {
  return (
    <div>
      <QuestionTitle text={question.title} />
      {question.body && (
        <p className="slate-subtitle" data-slate-copy="body">
          <RichText text={question.body} />
        </p>
      )}
      <button type="button" className="slate-cta" onClick={advance}>
        {question.cta ?? 'Continue'}
        <span className="slate-cta-hint">press Enter ↵</span>
      </button>
    </div>
  );
}
