'use client';

import type { WelcomeQuestion } from '@/types/Question.js';
import { RichText } from '../RichText.js';
import { QuestionTitle } from './QuestionTitle.js';

type Props = {
  question: WelcomeQuestion;
  advance: () => void;
};

export function WelcomeScreen({ question, advance }: Props) {
  return (
    <div>
      <QuestionTitle text={question.title} />
      {question.subtitle && (
        <p className="slate-subtitle" data-slate-copy="subtitle">
          <RichText text={question.subtitle} />
        </p>
      )}
      <button type="button" className="slate-cta" onClick={advance}>
        {question.cta ?? 'Start'}
        <span className="slate-cta-hint">press Enter ↵</span>
      </button>
    </div>
  );
}
