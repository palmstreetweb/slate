import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FormRecord } from '../examples/_admin/_formsStore.js';
import type * as Router from '../examples/_admin/_router.js';

const state = vi.hoisted(() => ({
  cloud: true,
  pendingWrites: false,
  forms: new Map<string, FormRecord>(),
  listeners: new Set<() => void>(),
  updateForm: vi.fn(),
}));

vi.mock('../examples/_admin/shell/AdminShell.js', () => ({
  AdminShell: ({
    children,
    rightSlot,
    crumbs,
  }: {
    children?: ReactNode;
    rightSlot?: ReactNode;
    crumbs?: ReactNode;
  }) => (
    <div data-slate-forms="" data-theme-name="slate">
      <header>
        {crumbs}
        {rightSlot}
      </header>
      {children}
    </div>
  ),
}));

vi.mock('../examples/_admin/_formsStore.js', () => {
  const notify = () => state.listeners.forEach((l) => l());
  return {
    getForm: (id: string) => state.forms.get(id) ?? null,
    updateForm: (id: string, patch: Partial<FormRecord>): [FormRecord | null, boolean] => {
      state.updateForm(id, patch);
      const prev = state.forms.get(id);
      if (!prev) return [null, false];
      const next = { ...prev, ...patch, updatedAt: new Date().toISOString() };
      state.forms.set(id, next);
      notify();
      return [next, true];
    },
    subscribe: (l: () => void) => {
      state.listeners.add(l);
      return () => state.listeners.delete(l);
    },
    hasUnpublishedChanges: () => false,
    publishForm: vi.fn(),
    hasUnsavedEdits: () => false,
    unpublishForm: vi.fn(),
    createFormAsync: vi.fn(),
    permanentlyDeleteForm: vi.fn(),
    setFormFillPassword: vi.fn(),
    supportsCloseSettings: () => false,
    supportsNotifyEmail: () => false,
    setFormNotifyEmail: vi.fn(),
  };
});

vi.mock('../examples/_admin/neon/env.js', () => ({ isNeonConfigured: () => state.cloud }));
vi.mock('../examples/_admin/neon/formsRemote.js', () => ({
  hasPendingFormWritesRemote: () => state.pendingWrites,
  isSharedFormRemote: () => false,
}));
vi.mock('../examples/_admin/_router.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Router>();
  return { ...actual, navigate: vi.fn() };
});
vi.mock('../examples/_admin/uiSounds.js', () => ({ playUiSound: vi.fn() }));
vi.mock('../examples/_admin/components/SharePanel.js', () => ({ SharePanel: () => null }));

import { FormEditor } from '../examples/_admin/pages/FormEditor.js';
import { ToastProvider } from '../examples/_admin/toast.js';
import { ConfirmProvider } from '../examples/_admin/_confirm.js';
import { PromptFormTitleProvider } from '../examples/_admin/promptFormTitle.js';

beforeAll(() => {
  if (!window.matchMedia) {
    window.matchMedia = () =>
      ({
        matches: false,
        media: '',
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList;
  }
});

function seedForm(overrides: Partial<FormRecord> = {}): FormRecord {
  const form: FormRecord = {
    id: 'f_sync_1',
    name: 'Original Title',
    slug: '12345678',
    createdAt: '2026-12-18T00:00:00Z',
    updatedAt: '2026-12-18T00:00:00Z',
    status: 'draft',
    schema: {
      brand: { name: 'Original Title' },
      theme: 'swiss',
      themeMode: 'toggle',
      questions: [
        { id: 'q1', type: 'short_text', title: 'Original question?', required: true },
        { id: 'done', type: 'thanks', title: 'Thanks' },
      ],
    },
    ...overrides,
  };
  state.forms.set(form.id, form);
  return form;
}

beforeEach(() => {
  state.cloud = true;
  state.pendingWrites = false;
  state.forms.clear();
  state.listeners.clear();
  state.updateForm.mockReset();
});

afterEach(() => {
  cleanup();
});

function mountEditor(formId: string) {
  return render(
    <ToastProvider>
      <ConfirmProvider>
        <PromptFormTitleProvider>
          <FormEditor formId={formId} />
        </PromptFormTitleProvider>
      </ConfirmProvider>
    </ToastProvider>,
  );
}

describe('FormEditor remote sync and cloud save status', () => {
  it('adopts newer remote edits when idle so a stale tab never overwrites newer changes', () => {
    const initial = seedForm();
    mountEditor(initial.id);

    expect(screen.getByDisplayValue('Original Title')).toBeTruthy();
    expect(state.updateForm).not.toHaveBeenCalled();

    // Simulate another tab/device/collaborator saving a newer version and refreshFormsRemote notifying
    const updatedFromRemote: FormRecord = {
      ...initial,
      name: 'Updated Elsewhere',
      updatedAt: '2026-12-18T00:05:00Z',
      schema: {
        ...initial.schema,
        brand: { name: 'Updated Elsewhere' },
        questions: [
          { id: 'q1', type: 'short_text', title: 'Updated remote question?', required: true },
          { id: 'done', type: 'thanks', title: 'Thanks' },
        ],
      },
    };
    act(() => {
      state.forms.set(initial.id, updatedFromRemote);
      state.listeners.forEach((l) => l());
    });

    // Editor adopts the remote update and does NOT echo-write back to updateForm
    expect(screen.getByDisplayValue('Updated Elsewhere')).toBeTruthy();
    expect(state.updateForm).not.toHaveBeenCalled();
  });

  it('shows "Saving…" in cloud mode until Neon confirms with slate-persist-ok', async () => {
    const user = userEvent.setup();
    const initial = seedForm();
    mountEditor(initial.id);

    const nameInput = screen.getByDisplayValue('Original Title');
    await user.type(nameInput, '!');

    // Before Neon confirms, header must say "Saving…" — never falsely claim "Saved"
    expect(screen.getByRole('status').textContent).toBe('Saving…');

    act(() => {
      window.dispatchEvent(
        new CustomEvent('slate-persist-ok', { detail: { kind: 'form', formId: initial.id } }),
      );
    });

    expect(screen.getByRole('status').textContent).toMatch(/^Saved /);
  });
});
