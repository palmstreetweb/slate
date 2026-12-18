/**
 * Respondent pages carry no Slate / Palm Street Web branding (normal or ?embed=1),
 * set the browser tab title to the form's name, and Thank You screens can hide
 * their restart button so one-response surveys don't loop back to Welcome.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { defineSchema, Form } from '@/index.js';
import type { Question, ThanksQuestion } from '@/index.js';

const api = vi.hoisted(() => ({
  fetchPublishedFormBySlug: vi.fn(),
  unlockPublicForm: vi.fn(),
  submitPublicResponse: vi.fn(),
  metaToPayload: vi.fn(),
  fetchSlotsLeft: vi.fn(),
  newSubmitId: vi.fn(),
}));

const playUiSound = vi.hoisted(() => vi.fn());

vi.mock('../examples/_admin/neon/publicApi.js', () => api);
vi.mock('../examples/_admin/neon/config.js', () => ({ isNeonConfigured: () => true }));
vi.mock('../examples/_admin/hostFileUpload.js', () => ({ hostFileUpload: vi.fn() }));
vi.mock('../examples/_admin/resolveUploadMeta.js', () => ({ resolveUploadMeta: vi.fn() }));
vi.mock('../examples/_admin/uiSounds.js', () => ({ playUiSound }));

import { LoadingScreen } from '../examples/_admin/shell/LoadingScreen.js';
import { PublicFill } from '../examples/_admin/pages/PublicFill.js';
import { Inspector } from '../examples/_admin/components/Inspector.js';

const studySchema = defineSchema({
  brand: { name: 'Nursing Study Questionnaire' },
  theme: 'sunset',
  themeMode: 'light',
  questions: [
    { id: 'welcome', type: 'welcome', title: 'Welcome' },
    { id: 'done', type: 'thanks', title: 'Thank you', cta: 'Close', allowRestart: false },
  ],
});

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  playUiSound.mockReset();
  document.title = 'Slate';
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState({}, '', '/');
  document.title = 'Slate';
});

describe('LoadingScreen branding', () => {
  it('shows the Slate lockup and chime by default for the studio', () => {
    const { container } = render(<LoadingScreen />);
    expect(container.querySelector('.slate-loading-brand svg')).toBeTruthy();
    expect(container.querySelector('.slate-loading--plain')).toBeNull();
    expect(playUiSound).toHaveBeenCalledWith('loading');
  });

  it('omits the Slate logo and chime when branded=false (respondent pages)', () => {
    const { container } = render(<LoadingScreen label="Loading form" branded={false} />);
    expect(container.querySelector('svg')).toBeNull();
    expect(container.querySelector('.slate-loading--plain')).toBeTruthy();
    expect(playUiSound).not.toHaveBeenCalled();
  });

  it('marks embed mode while loading so iframes stay transparent', () => {
    const { container } = render(<LoadingScreen label="Loading form" branded={false} embed />);
    expect(container.querySelector('.slate-loading.slate-embed.slate-loading--embed')).toBeTruthy();
    expect(container.querySelector('svg')).toBeNull();
  });
});

describe('PublicFill branding & document title', () => {
  it('shows no Slate logo while loading, sets document.title to the form name, and renders no bottom strip', async () => {
    let resolveForm!: (v: unknown) => void;
    api.fetchPublishedFormBySlug.mockReturnValue(
      new Promise((r) => {
        resolveForm = r;
      }),
    );

    window.history.replaceState({}, '', '/forms/86787176');
    const { container } = render(<PublicFill slug="86787176" />);

    expect(container.querySelector('.slate-loading svg')).toBeNull();
    expect(document.title).toBe('Form');

    resolveForm({
      id: 'f_study',
      name: 'Nursing Study Questionnaire',
      slug: '86787176',
      locked: false,
      schema: studySchema,
    });

    expect(await screen.findByText('Welcome')).toBeTruthy();
    expect(document.title).toBe('Nursing Study Questionnaire');
    expect(container.querySelector('.slate-public-respond > p')).toBeNull();
    expect(container.textContent).not.toMatch(/\bSlate\b|Palm Street|Powered by/i);
  });

  it('keeps ?embed=1 unbranded during load and after load', async () => {
    let resolveForm!: (v: unknown) => void;
    api.fetchPublishedFormBySlug.mockReturnValue(
      new Promise((r) => {
        resolveForm = r;
      }),
    );

    window.history.replaceState({}, '', '/forms/86787176?embed=1');
    const { container } = render(<PublicFill slug="86787176" />);

    expect(container.querySelector('.slate-loading.slate-embed')).toBeTruthy();
    expect(container.querySelector('.slate-loading svg')).toBeNull();

    resolveForm({
      id: 'f_study',
      name: 'Nursing Study Questionnaire',
      slug: '86787176',
      locked: false,
      schema: studySchema,
    });

    expect(await screen.findByText('Welcome')).toBeTruthy();
    expect(container.querySelector('.slate-public-respond.slate-embed')).toBeTruthy();
    expect(container.textContent).not.toMatch(/\bSlate\b|Palm Street|Powered by/i);
  });
});

describe('ThanksScreen allowRestart', () => {
  const makeSchema = (thanks: Partial<ThanksQuestion>) =>
    defineSchema({
      brand: { name: 'Study' },
      theme: 'sunset',
      themeMode: 'light',
      questions: [
        { id: 'q1', type: 'yes_no', title: 'Ready?' },
        { id: 'done', type: 'thanks', title: 'All done', ...thanks },
      ],
    });

  it('hides the restart button when allowRestart is false, even if cta is set', async () => {
    render(<Form schema={makeSchema({ cta: 'Close', allowRestart: false })} onSubmit={vi.fn()} />);
    fireEvent.click(await screen.findByRole('radio', { name: /Yes/ }));
    expect(await screen.findByText('response received', {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Submit another' })).toBeNull();
  });

  it('keeps the restart button by default', async () => {
    render(<Form schema={makeSchema({})} onSubmit={vi.fn()} />);
    fireEvent.click(await screen.findByRole('radio', { name: /Yes/ }));
    expect(await screen.findByText('response received', {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit another' })).toBeTruthy();
  });

  it('Inspector lets owners toggle Allow Another Response and labels the button field clearly', () => {
    const onChange = vi.fn();
    const q: ThanksQuestion = { id: 'done', type: 'thanks', title: 'Thanks!', cta: 'Close' };
    const all: Question[] = [q];

    const { rerender } = render(
      <Inspector
        question={q}
        allQuestions={all}
        canDelete={false}
        onChange={onChange}
        onDelete={vi.fn()}
      />,
    );

    const toggle = screen.getByRole('checkbox', { name: 'Allow Another Response' });
    expect(toggle).toBeChecked();
    expect(screen.getByLabelText('Restart Button Label')).toHaveValue('Close');

    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith({ allowRestart: false });

    rerender(
      <Inspector
        question={{ ...q, allowRestart: false }}
        allQuestions={all}
        canDelete={false}
        onChange={onChange}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByRole('checkbox', { name: 'Allow Another Response' })).not.toBeChecked();
    expect(screen.queryByLabelText('Restart Button Label')).toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Allow Another Response' }));
    expect(onChange).toHaveBeenLastCalledWith({ allowRestart: undefined });
  });
});
