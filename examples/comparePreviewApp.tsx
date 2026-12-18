/**
 * Throwaway live preview comparing 3 ways to handle "Adult vs Juvenile"
 * (or any two-group comparison) in Slate using Shara's real ER scenario.
 * Delete this file, comparePreview.css, and /compare-preview once Caleb decides.
 */

import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { MatrixQuestion, ResolvedThemeMode } from '@/index.js';
import type { MatrixAnswer } from '@/types/Answers.js';
import { TopBar } from '@/components/chrome/TopBar.js';
import { ProgressBar } from '@/components/chrome/ProgressBar.js';
import { FooterCounter } from '@/components/chrome/FooterCounter.js';
import { ThemeDecoration } from '@/components/ThemeDecoration.js';
import { MatrixField } from '@/components/questions/MatrixField.js';
import { CHOICE_LETTERS } from '@/utils/letters.js';

import '@/styles/tokens.css';
import '@/styles/animations.css';
import '@/styles/base.css';
import '@/styles/questions.css';
import '@/styles/motion.css';
import './comparePreview.css';

type ModeId = 'matrix' | 'tags' | 'tabs';

const ER_SCENARIO =
  'The patient, one of Jehovah’s Witnesses, presents to the emergency room following an automobile accident. They are unconscious, but have on their person an advanced directive, “blood card” stating that they refuse allogeneic blood transfusions. The patient has no family member present. The physician states this is a life-threatening situation and that the patient requires a blood transfusion or they will die. The health care providers perform a blood transfusion on this patient with neither the patient’s knowledge nor consent.';

const FEELINGS = [
  { label: 'I do not understand that', value: 'do_not_understand' },
  { label: 'I do not agree, but I accepted it', value: 'do_not_agree_accepted' },
  { label: 'Nothing, it is irrelevant to me', value: 'irrelevant' },
  {
    label: 'Desire to gain more information about treating without blood',
    value: 'desire_more_info',
  },
  { label: 'Desire to include family in the decision', value: 'desire_include_family' },
  { label: 'Helpless', value: 'helpless' },
  { label: 'Shocked', value: 'shocked' },
  { label: 'Discouraged', value: 'discouraged' },
  { label: 'Frustrated', value: 'frustrated' },
  { label: 'Compassion', value: 'compassion' },
  { label: 'I would want to respect the patient’s choice', value: 'respect_choice' },
  { label: 'Respect for the patient’s religious belief', value: 'respect_religious_belief' },
] as const;

const MATRIX_Q: MatrixQuestion = {
  id: 'er_matrix',
  type: 'matrix',
  title: 'What are your feelings about this emergency-room scenario?',
  description: ER_SCENARIO,
  multiple: true,
  required: false,
  columns: [
    { label: 'Adult', value: 'adult' },
    { label: 'Juvenile', value: 'juvenile' },
  ],
  rows: FEELINGS,
};

const TABS: ReadonlyArray<{ id: ModeId; label: string; summary: string }> = [
  {
    id: 'matrix',
    label: '1 · Matrix (already live today)',
    summary:
      'Uses Slate’s existing Matrix with "Allow Multiple Per Row" on and "Required" off. Check Adult, Juvenile, both, or neither on one screen.',
  },
  {
    id: 'tags',
    label: '2 · Tag Pill + Pinned Scenario',
    summary:
      'Keeps normal checklists, adds a bold Adult/Juvenile badge pill on both the live form and studio outline, plus a collapsible ER Scenario card.',
  },
  {
    id: 'tabs',
    label: '3 · Tabbed Multi-Choice ("Compare Groups")',
    summary:
      'Write options once. Respondent flips smoothly from Adult → Juvenile in one screen, with live counts and side-by-side summary.',
  },
];

function MatrixDemo() {
  const [val, setVal] = useState<MatrixAnswer>({});
  const [done, setDone] = useState(false);

  return (
    <div>
      <div className="slate-step-badge">
        <span>12</span>
        <span className="slate-step-sep">→</span>
      </div>
      <MatrixField
        question={MATRIX_Q}
        answers={{}}
        initialValue={val}
        onAnswer={(next) => {
          setVal(next);
          setDone(false);
        }}
        onAdvance={() => setDone(true)}
      />
      {done && (
        <p className="slate-hint" style={{ marginTop: 14 }}>
          Saved {Object.values(val).filter((v) => Array.isArray(v) && v.length > 0).length} rows!
          (In a real form, this advances to Question 13.)
        </p>
      )}
    </div>
  );
}

function TagsAndScenarioDemo() {
  const [part, setPart] = useState<'adult' | 'juvenile'>('adult');
  const [scenarioOpen, setScenarioOpen] = useState(true);
  const [picked, setPicked] = useState<{ adult: string[]; juvenile: string[] }>({
    adult: ['compassion', 'respect_choice'],
    juvenile: [],
  });

  const currentPicks = picked[part];
  const toggle = (v: string) =>
    setPicked((prev) => ({
      ...prev,
      [part]: prev[part].includes(v) ? prev[part].filter((x) => x !== v) : [...prev[part], v],
    }));

  return (
    <div>
      {/* Pinned Scenario Context Card */}
      <div className="cp-context-card">
        <button
          type="button"
          className="cp-context-toggle"
          aria-expanded={scenarioOpen}
          onClick={() => setScenarioOpen((o) => !o)}
        >
          <span>Pinned Context · Emergency Room Scenario</span>
          <span>{scenarioOpen ? 'Hide ▴' : 'Read scenario ▾'}</span>
        </button>
        {scenarioOpen && <p className="cp-context-body">{ER_SCENARIO}</p>}
      </div>

      {/* Step badge + bold Adult/Juvenile Tag Pill */}
      <div className="cp-step-row">
        <div className="slate-step-badge">
          <span>{part === 'adult' ? '12' : '13'}</span>
          <span className="slate-step-sep">→</span>
        </div>
        <span className={`cp-tag-pill${part === 'juvenile' ? ' cp-tag-pill--alt' : ''}`}>
          {part === 'adult' ? 'A · Adult Patient' : 'B · Juvenile Patient'}
        </span>
      </div>

      <h1 className="slate-title">
        {part === 'adult'
          ? 'What are your feelings when the patient is an Adult?'
          : 'What are your feelings when the patient is a Juvenile?'}
      </h1>
      <p className="slate-pick-hint">Pick as many as you like</p>

      <div className="slate-choices" role="group">
        {FEELINGS.slice(0, 8).map((opt, i) => {
          const on = currentPicks.includes(opt.value);
          return (
            <button
              key={opt.value}
              type="button"
              role="checkbox"
              aria-checked={on}
              className={`slate-choice${on ? ' slate-choice--selected' : ''}`}
              onClick={() => toggle(opt.value)}
            >
              <span className="slate-choice-badge">{CHOICE_LETTERS[i]}</span>
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>

      <div className="slate-actions">
        <button
          type="button"
          className="slate-ok-btn"
          onClick={() => {
            if (part === 'adult') {
              setPart('juvenile');
              setScenarioOpen(false);
            } else {
              setPart('adult');
              setScenarioOpen(true);
            }
          }}
        >
          {part === 'adult' ? 'OK — Next (Juvenile) →' : 'OK ✓ (Back to Adult demo)'}
        </button>
      </div>

      {/* Mini preview of how the Studio left outline differentiates them */}
      <div className="cp-editor-strip">
        <p className="cp-editor-strip-title">How it looks in the Studio left outline</p>
        <div
          className={`cp-editor-row${part === 'adult' ? ' cp-editor-row--active' : ''}`}
          onClick={() => {
            setPart('adult');
            setScenarioOpen(true);
          }}
        >
          <span>14</span>
          <span className="cp-editor-tag">Adult</span>
          <span>What are your feelings when the patient is an Adult?</span>
        </div>
        <div
          className={`cp-editor-row${part === 'juvenile' ? ' cp-editor-row--active' : ''}`}
          onClick={() => {
            setPart('juvenile');
            setScenarioOpen(false);
          }}
        >
          <span>15</span>
          <span className="cp-editor-tag cp-editor-tag--alt">Juvenile</span>
          <span>What are your feelings when the patient is a Juvenile?</span>
        </div>
      </div>
    </div>
  );
}

function TabbedGroupsDemo() {
  const [tab, setTab] = useState<'adult' | 'juvenile'>('adult');
  const [picked, setPicked] = useState<{ adult: string[]; juvenile: string[] }>({
    adult: ['respect_choice', 'compassion'],
    juvenile: ['helpless', 'frustrated'],
  });
  const [showSummary, setShowSummary] = useState(false);

  const current = picked[tab];
  const toggle = (v: string) => {
    setShowSummary(false);
    setPicked((prev) => ({
      ...prev,
      [tab]: prev[tab].includes(v) ? prev[tab].filter((x) => x !== v) : [...prev[tab], v],
    }));
  };

  return (
    <div>
      <div className="slate-step-badge">
        <span>12</span>
        <span className="slate-step-sep">→</span>
      </div>

      <h1 className="slate-title">What are your feelings about this emergency-room scenario?</h1>
      <p className="slate-subtitle slate-q-desc">{ER_SCENARIO}</p>

      {/* Segmented Adult / Juvenile group switcher */}
      <div className="cp-group-tabs" role="tablist" aria-label="Patient group">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'adult'}
          className={`cp-group-tab${tab === 'adult' ? ' cp-group-tab--active' : ''}`}
          onClick={() => setTab('adult')}
        >
          <span>A · Adult Patient</span>
          <span className="cp-group-count">{picked.adult.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'juvenile'}
          className={`cp-group-tab${tab === 'juvenile' ? ' cp-group-tab--active' : ''}`}
          onClick={() => setTab('juvenile')}
        >
          <span>B · Juvenile Patient</span>
          <span className="cp-group-count">{picked.juvenile.length}</span>
        </button>
      </div>

      <p className="slate-pick-hint">
        Choosing for <strong>{tab === 'adult' ? 'Adult Patient' : 'Juvenile Patient'}</strong> —
        pick as many as you like
      </p>

      <div className="slate-choices" role="group">
        {FEELINGS.slice(0, 8).map((opt, i) => {
          const on = current.includes(opt.value);
          return (
            <button
              key={opt.value}
              type="button"
              role="checkbox"
              aria-checked={on}
              className={`slate-choice${on ? ' slate-choice--selected' : ''}`}
              onClick={() => toggle(opt.value)}
            >
              <span className="slate-choice-badge">{CHOICE_LETTERS[i]}</span>
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>

      <div className="slate-actions">
        {tab === 'adult' ? (
          <button type="button" className="slate-ok-btn" onClick={() => setTab('juvenile')}>
            Next: Juvenile Patient →
          </button>
        ) : (
          <button type="button" className="slate-ok-btn" onClick={() => setShowSummary(true)}>
            OK ✓
          </button>
        )}
      </div>

      {showSummary && (
        <div className="cp-summary-card">
          <p className="cp-summary-heading">Your recorded comparison (1 question, 2 groups)</p>
          {FEELINGS.slice(0, 8)
            .filter((f) => picked.adult.includes(f.value) || picked.juvenile.includes(f.value))
            .map((f) => (
              <div key={f.value} className="cp-summary-row">
                <span>{f.label}</span>
                <span>{picked.adult.includes(f.value) ? '✓ Adult' : '—'}</span>
                <span>{picked.juvenile.includes(f.value) ? '✓ Juvenile' : '—'}</span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

function ComparePreview() {
  const [tab, setTab] = useState<ModeId>('tags');
  const [mode, setMode] = useState<ResolvedThemeMode>('light');
  const [phone, setPhone] = useState(false);

  const meta = TABS.find((t) => t.id === tab)!;

  return (
    <div className="cp-shell">
      <header className="cp-bar">
        <div className="cp-group" role="tablist" aria-label="Comparison design">
          <span className="cp-label">Pattern</span>
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`cp-pill${tab === t.id ? ' cp-pill--active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="cp-group">
          <span className="cp-label">Mode</span>
          {(['light', 'dark'] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={`cp-pill${mode === m ? ' cp-pill--active' : ''}`}
              onClick={() => setMode(m)}
            >
              {m === 'light' ? 'Light' : 'Dark'}
            </button>
          ))}
          <span className="cp-label" style={{ marginLeft: 8 }}>
            Size
          </span>
          <button
            type="button"
            className={`cp-pill${!phone ? ' cp-pill--active' : ''}`}
            onClick={() => setPhone(false)}
          >
            Desktop
          </button>
          <button
            type="button"
            className={`cp-pill${phone ? ' cp-pill--active' : ''}`}
            onClick={() => setPhone(true)}
          >
            Phone (375px)
          </button>
        </div>
      </header>

      <div className="cp-note">
        <span>
          <strong>{meta.label}:</strong> {meta.summary}
        </span>
        <span>Interactive — click options &amp; buttons below.</span>
      </div>

      <main className={`cp-viewport-wrap${phone ? '' : ' cp-viewport-wrap--desktop'}`}>
        <div className={`cp-frame${phone ? ' cp-frame--phone' : ''}`}>
          <div
            data-slate-forms=""
            data-theme-name="sunset"
            data-theme={mode}
            data-has-decoration=""
            data-reduced-motion=""
          >
            <ThemeDecoration themeName="sunset" step={tab === 'tags' ? 4 : 3} />
            <ProgressBar value={75} />
            <TopBar
              brandName="Bloodless But Not Helpless - Nursing Study Questionnaire"
              showBack
              onBack={() => {}}
            />
            <div className="slate-stage">
              <div className="slate-stage-content">
                {tab === 'matrix' && <MatrixDemo />}
                {tab === 'tags' && <TagsAndScenarioDemo />}
                {tab === 'tabs' && <TabbedGroupsDemo />}
              </div>
            </div>
            <FooterCounter current={12} total={16} />
          </div>
        </div>
      </main>
    </div>
  );
}

export function mountComparePreview(root: HTMLElement): void {
  document.title = 'Adult vs Juvenile patterns · Slate';
  createRoot(root).render(
    <StrictMode>
      <ComparePreview />
    </StrictMode>,
  );
}
