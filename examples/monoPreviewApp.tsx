/**
 * Throwaway live preview for Mono theme overlap options (2026-12-18).
 * Real Slate engine components + switcher so Caleb can compare options live.
 * Delete this file, monoPreview.css, and its /mono-preview route once picked.
 */

import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Question, ResolvedThemeMode } from '@/index.js';
import type { LooseAnswers } from '@/types/Answers.js';
import { TopBar } from '@/components/chrome/TopBar.js';
import { ProgressBar } from '@/components/chrome/ProgressBar.js';
import { FooterCounter } from '@/components/chrome/FooterCounter.js';
import { ThemeDecoration } from '@/components/ThemeDecoration.js';
import { QuestionRenderer } from '@/components/questions/QuestionRenderer.js';

import '@/styles/tokens.css';
import '@/styles/animations.css';
import '@/styles/base.css';
import '@/styles/questions.css';
import '@/styles/motion.css';
import './monoPreview.css';

type OptionId = 'current' | '1' | '2' | '3' | '4';

const OPTIONS: ReadonlyArray<{
  id: OptionId;
  label: string;
  summary: string;
}> = [
  {
    id: 'current',
    label: '0 · Current (bug)',
    summary:
      'Today on main: pure black/white shapes at 100% opacity slash straight through same-color text and hide ← back.',
  },
  {
    id: '1',
    label: '1 · Soft tonal backdrop',
    summary:
      'Mono shapes sit at 12% opacity (architectural gray tint) + page-color patch on ← back & n / m. Keeps open full-bleed layout and bold B&W confetti.',
  },
  {
    id: '2',
    label: '2 · Brutalist framed slab',
    summary:
      'Keeps 100% bold black/white shapes around the edges; puts each question on an opaque 2px framed brutalist slab + patch on ← back & n / m.',
  },
  {
    id: '3',
    label: '3 · Wireframe outlines',
    summary:
      'Turns filled shapes into crisp monochrome drafting outlines (22% opacity) + patch on ← back & n / m. Graphic poster energy with zero dark blotches.',
  },
  {
    id: '4',
    label: '4 · Clean minimal',
    summary:
      'Drops backdrop shapes on Mono altogether — pure stark black-and-white typography and 2px square borders.',
  },
];

const SAMPLE_QUESTIONS: ReadonlyArray<Question> = [
  {
    id: 'w',
    type: 'welcome',
    title: 'Welcome to the Nursing Study',
    subtitle: 'Anonymous survey from the AORN 2027 poster.',
    cta: 'Start',
  },
  {
    id: 'q1',
    type: 'single_choice',
    title: 'How would you rate your knowledge of non-blood management techniques?',
    options: [
      { label: 'Proficient', value: 'proficient' },
      { label: 'Fair', value: 'fair' },
      { label: 'Insufficient', value: 'insufficient' },
    ],
  },
  {
    id: 'q2',
    type: 'single_choice',
    title:
      'Do you think there should be a mandatory course on strategies to minimise blood loss during surgery and prevent blood transfusion?',
    options: [
      { label: 'Definitely Yes', value: 'yes' },
      { label: 'Rather Yes', value: 'rather_yes' },
      { label: 'Definitely No', value: 'no' },
    ],
  },
  {
    id: 'q3',
    type: 'single_choice',
    title:
      'Adult JWs should have a right to refuse blood transfusion for religious reasons even in life-threatening situations.',
    options: [
      { label: 'Definitely Yes', value: 'yes' },
      { label: 'Rather Yes', value: 'rather_yes' },
    ],
  },
  {
    id: 'q4',
    type: 'single_choice',
    title:
      'Do you feel prepared to care for a patient who requires treatment with non-blood management techniques?',
    options: [
      { label: 'Definitely Yes', value: 'yes' },
      { label: 'Rather Yes', value: 'rather_yes' },
    ],
  },
  {
    id: 'q5',
    type: 'single_choice',
    title: 'JWs should have a right to refuse blood transfusions in their minor children.',
    options: [
      { label: 'Definitely Yes', value: 'yes' },
      { label: 'Rather Yes', value: 'rather_yes' },
    ],
  },
  {
    id: 'q6',
    type: 'single_choice',
    title:
      'In the absence of JW parents consent for blood transfusion in their minor children a guardianship court order should be obtained.',
    options: [
      { label: 'Definitely Yes', value: 'yes' },
      { label: 'Rather Yes', value: 'rather_yes' },
    ],
  },
  {
    id: 'q7',
    type: 'single_choice',
    title:
      'An adult JW should have the right to access medical care with doctors specialized in non-blood management techniques.',
    options: [
      { label: 'Definitely Yes', value: 'yes' },
      { label: 'Rather Yes', value: 'rather_yes' },
    ],
  },
  {
    id: 'q8',
    type: 'single_choice',
    title:
      'Legal regulations should clearly describe how to express informed consent to medical treatment, including refusal of any therapy.',
    description: 'Step 8 shows the heaviest diagonal bars + top-right circle overlap.',
    options: [
      { label: 'Definitely Yes', value: 'yes' },
      { label: 'Rather Yes', value: 'rather_yes' },
      { label: 'I Don’t know', value: 'idk' },
    ],
  },
];

function MonoPreview() {
  const [opt, setOpt] = useState<OptionId>('1');
  const [mode, setMode] = useState<ResolvedThemeMode>('light');
  const [phone, setPhone] = useState(false);
  // Default to step 8 (the worst diagonal bar + top-right circle collision).
  const [step, setStep] = useState(8);
  const [answers, setAnswers] = useState<LooseAnswers>({});

  const q = SAMPLE_QUESTIONS[step]!;
  const currentMeta = OPTIONS.find((o) => o.id === opt)!;
  const optClass = opt === 'current' ? '' : `mp-opt-${opt}`;

  return (
    <div className={`mp-shell ${optClass}`}>
      <header className="mp-bar">
        <div className="mp-group" role="tablist" aria-label="Mono fix option">
          <span className="mp-label">Option</span>
          {OPTIONS.map((o) => (
            <button
              key={o.id}
              type="button"
              role="tab"
              aria-selected={opt === o.id}
              className={`mp-pill${o.id === 'current' ? ' mp-pill--bug' : ''}${opt === o.id ? ' mp-pill--active' : ''}`}
              onClick={() => setOpt(o.id)}
            >
              {o.label}
            </button>
          ))}
        </div>

        <div className="mp-group">
          <span className="mp-label">Mode</span>
          {(['light', 'dark'] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={`mp-pill${mode === m ? ' mp-pill--active' : ''}`}
              onClick={() => setMode(m)}
            >
              {m === 'light' ? 'Light' : 'Dark'}
            </button>
          ))}

          <span className="mp-label" style={{ marginLeft: 8 }}>
            Size
          </span>
          <button
            type="button"
            className={`mp-pill${!phone ? ' mp-pill--active' : ''}`}
            onClick={() => setPhone(false)}
          >
            Desktop
          </button>
          <button
            type="button"
            className={`mp-pill${phone ? ' mp-pill--active' : ''}`}
            onClick={() => setPhone(true)}
          >
            Phone (375px)
          </button>
        </div>

        <div className="mp-group" aria-label="Composition step">
          <span className="mp-label">Step</span>
          {SAMPLE_QUESTIONS.map((_, i) => (
            <button
              key={i}
              type="button"
              className={`mp-pill${step === i ? ' mp-pill--active' : ''}`}
              onClick={() => setStep(i)}
            >
              {i}
            </button>
          ))}
        </div>
      </header>

      <div className="mp-note">
        <span>
          <strong>{currentMeta.label}:</strong> {currentMeta.summary}
        </span>
        <span>Tip: try steps 2, 4, 6 &amp; 8 in both Light and Dark.</span>
      </div>

      <main className={`mp-viewport-wrap${phone ? '' : ' mp-viewport-wrap--desktop'}`}>
        <div className={`mp-frame${phone ? ' mp-frame--phone' : ''}`}>
          <div
            data-slate-forms=""
            data-theme-name="mono"
            data-theme={mode}
            data-has-decoration=""
            data-reduced-motion=""
          >
            <ThemeDecoration themeName="mono" step={step} />
            <ProgressBar value={(step / (SAMPLE_QUESTIONS.length - 1)) * 100} />
            <TopBar
              brandName="Bloodless But Not Helpless - Nursing Study Questionnaire"
              showBack={step > 0}
              onBack={() => setStep((s) => Math.max(0, s - 1))}
            />
            <div className="slate-stage">
              <div className="slate-stage-content">
                <QuestionRenderer
                  question={q}
                  answers={answers}
                  setAnswer={(id, val) =>
                    setAnswers((prev) => ({
                      ...prev,
                      [id]: typeof val === 'function' ? val(prev[id]) : val,
                    }))
                  }
                  advance={() => setStep((s) => (s + 1) % SAMPLE_QUESTIONS.length)}
                  stepNumber={step}
                  totalSteps={SAMPLE_QUESTIONS.length - 1}
                  submitStatus="idle"
                  submitError={null}
                  onRetrySubmit={() => {}}
                  onRestart={() => setStep(0)}
                  allQuestions={SAMPLE_QUESTIONS}
                />
              </div>
            </div>
            {step > 0 && <FooterCounter current={step} total={SAMPLE_QUESTIONS.length - 1} />}
          </div>
        </div>
      </main>
    </div>
  );
}

export function mountMonoPreview(root: HTMLElement): void {
  document.title = 'Mono overlap options · Slate';
  createRoot(root).render(
    <StrictMode>
      <MonoPreview />
    </StrictMode>,
  );
}
