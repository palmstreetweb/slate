import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  addFormCollaboratorRemote,
  isMissingCollaboratorRpc,
  listFormCollaboratorsRemote,
  normalizeCollaboratorEmail,
  removeFormCollaboratorRemote,
} from '../examples/_admin/neon/collaboratorsRemote.js';
import {
  clearFormsRemoteCache,
  getFormQuotaRemote,
  isSharedFormRemote,
  setFormsRemoteAuth,
} from '../examples/_admin/neon/formsRemote.js';
import { ShareCollaborators } from '../examples/_admin/components/ShareCollaborators.js';
import { ToastProvider } from '../examples/_admin/toast.js';
import { rowToFormRecord } from '../examples/_admin/neon/mappers.js';
import type { DbFormRow } from '../examples/_admin/neon/database.types.js';

const rpcMock = vi.fn();

vi.mock('../examples/_admin/neon/client.js', () => ({
  getNeon: () => ({
    rpc: rpcMock,
  }),
  getInviteSendUrl: () => null,
}));

vi.mock('../examples/_admin/neon/ensureAuth.js', () => ({
  ensureAuthForDataApi: vi.fn(async () => ({
    accessToken: 'test-token',
    email: 'owner@example.com',
  })),
  waitForAuthReady: vi.fn(async () => ({
    ok: true,
    authUid: 'user-owner',
    clientEmail: 'owner@example.com',
  })),
}));

beforeEach(() => {
  rpcMock.mockReset();
  clearFormsRemoteCache();
});

afterEach(() => {
  cleanup();
});

describe('collaborator email normalization and RPC detection (ADR-077)', () => {
  it('normalizes valid emails and rejects malformed ones', () => {
    expect(normalizeCollaboratorEmail('  Shara@Example.COM  ')).toBe('shara@example.com');
    expect(normalizeCollaboratorEmail('')).toBeNull();
    expect(normalizeCollaboratorEmail('not-an-email')).toBeNull();
    expect(normalizeCollaboratorEmail('a@b')).toBeNull();
    expect(normalizeCollaboratorEmail('has space@example.com')).toBeNull();
    expect(normalizeCollaboratorEmail(`${'a'.repeat(250)}@x.co`)).toBeNull();
  });

  it('detects missing RPC errors before migration 025 is applied', () => {
    expect(isMissingCollaboratorRpc({ code: '42883', message: 'function does not exist' })).toBe(
      true,
    );
    expect(isMissingCollaboratorRpc({ code: 'PGRST202', message: 'not in schema cache' })).toBe(
      true,
    );
    expect(
      isMissingCollaboratorRpc({ message: 'Could not find public.list_form_collaborators' }),
    ).toBe(true);
    expect(isMissingCollaboratorRpc({ code: '42501', message: 'permission denied' })).toBe(false);
  });
});

describe('collaboratorsRemote RPC client', () => {
  it('returns supported: false when migration 025 is not yet applied', async () => {
    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find function list_form_collaborators' },
    });
    const res = await listFormCollaboratorsRemote('f_1');
    expect(res).toEqual({ ok: true, supported: false, collaborators: [] });
  });

  it('lists collaborators returned by the RPC', async () => {
    rpcMock.mockResolvedValueOnce({
      data: [{ email: 'shara@example.com', created_at: '2026-12-18T00:00:00Z' }],
      error: null,
    });
    const res = await listFormCollaboratorsRemote('f_1');
    expect(res).toEqual({
      ok: true,
      supported: true,
      collaborators: [{ email: 'shara@example.com', createdAt: '2026-12-18T00:00:00Z' }],
    });
  });

  it('maps self-invite and limit errors to friendly messages', async () => {
    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { code: 'P0001', message: 'COLLABORATOR_SELF' },
    });
    const selfRes = await addFormCollaboratorRemote('f_1', 'owner@example.com');
    expect(selfRes).toEqual({ ok: false, message: 'You already own this form.' });

    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { code: 'P0001', message: 'COLLABORATOR_LIMIT' },
    });
    const limitRes = await addFormCollaboratorRemote('f_1', 'other@example.com');
    expect(limitRes).toEqual({
      ok: false,
      message: 'You can add up to 20 collaborators per form.',
    });
  });

  it('normalizes email before calling add/remove RPCs', async () => {
    rpcMock.mockResolvedValueOnce({ data: 'friend@example.com', error: null });
    const added = await addFormCollaboratorRemote('f_1', '  FRIEND@Example.com ');
    expect(added).toEqual({ ok: true, email: 'friend@example.com' });
    expect(rpcMock).toHaveBeenCalledWith('add_form_collaborator', {
      p_form_id: 'f_1',
      p_email: 'friend@example.com',
    });

    rpcMock.mockResolvedValueOnce({ data: true, error: null });
    const removed = await removeFormCollaboratorRemote('f_1', 'FRIEND@Example.com');
    expect(removed).toEqual({ ok: true, removed: true });
    expect(rpcMock).toHaveBeenCalledWith('remove_form_collaborator', {
      p_form_id: 'f_1',
      p_email: 'friend@example.com',
    });
  });
});

describe('ShareCollaborators UI', () => {
  it('hides cleanly when migration 025 is not applied', async () => {
    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { code: 'PGRST202', message: 'missing function' },
    });
    const { container } = render(
      <ToastProvider>
        <ShareCollaborators formId="f_1" sharedWithMe={false} />
      </ToastProvider>,
    );
    await waitFor(() => expect(rpcMock).toHaveBeenCalledTimes(1));
    expect(container.querySelector('.slate-share-collab')).toBeNull();
  });

  it('lets the owner add and remove a collaborator', async () => {
    rpcMock
      .mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: 'shara@example.com', error: null })
      .mockResolvedValueOnce({ data: true, error: null });

    render(
      <ToastProvider>
        <ShareCollaborators formId="f_1" sharedWithMe={false} />
      </ToastProvider>,
    );

    const addPersonBtn = await screen.findByRole('button', { name: 'Add person' });
    fireEvent.click(addPersonBtn);

    const input = screen.getByLabelText('Collaborator email');
    fireEvent.change(input, { target: { value: 'Shara@Example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(await screen.findByText('shara@example.com')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Remove shara@example.com' }));
    await waitFor(() => expect(screen.queryByText('shara@example.com')).toBeNull());
  });

  it('shows Shared with you + Leave for a collaborator', async () => {
    setFormsRemoteAuth('user-collab', 'shara@example.com');
    rpcMock
      .mockResolvedValueOnce({
        data: [{ email: 'shara@example.com', created_at: '2026-12-18T00:00:00Z' }],
        error: null,
      })
      .mockResolvedValueOnce({ data: true, error: null });

    const onLeft = vi.fn();
    render(
      <ToastProvider>
        <ShareCollaborators formId="f_1" sharedWithMe={true} onLeftForm={onLeft} />
      </ToastProvider>,
    );

    expect(await screen.findByText('Shared with you')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add person' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(onLeft).toHaveBeenCalledTimes(1));
    expect(rpcMock).toHaveBeenLastCalledWith('remove_form_collaborator', {
      p_form_id: 'f_1',
      p_email: 'shara@example.com',
    });
  });
});

describe('ownership detection and migration 025 invariants', () => {
  it('distinguishes owned vs shared forms from owner_id', () => {
    setFormsRemoteAuth('user-a', 'a@example.com');
    const baseRow: DbFormRow = {
      id: 'f_1',
      name: 'Test',
      slug: '12345678',
      schema: { brand: { name: 'Test' }, theme: 'swiss', themeMode: 'toggle', questions: [] },
      published_schema: null,
      status: 'draft',
      owner_id: 'user-a',
      created_at: '2026-12-18T00:00:00Z',
      updated_at: '2026-12-18T00:00:00Z',
      deleted_at: null,
    };
    const owned = rowToFormRecord(baseRow);
    const shared = rowToFormRecord({ ...baseRow, id: 'f_2', owner_id: 'user-b' });
    expect(isSharedFormRemote(owned)).toBe(false);
    expect(isSharedFormRemote(shared)).toBe(true);
    expect(getFormQuotaRemote().used).toBe(0);
  });

  it('migration 025 locks down form_collaborators with forced RLS, SECURITY DEFINER RPCs, and rollback', () => {
    const sql = readFileSync(
      resolve(process.cwd(), 'neon/migrations/025_form_collaborators.sql'),
      'utf8',
    );
    expect(sql).toContain('alter table public.form_collaborators enable row level security');
    expect(sql).toContain('alter table public.form_collaborators force row level security');
    expect(sql).toContain(
      'revoke all on public.form_collaborators from public, authenticated, anonymous',
    );
    expect(sql).toContain('create or replace function public.list_form_collaborators');
    expect(sql).toContain('create or replace function public.add_form_collaborator');
    expect(sql).toContain('create or replace function public.remove_form_collaborator');
    expect(sql).toContain('new.deleted_at := old.deleted_at;');
    expect(sql).toContain('-- Rollback');
  });
});
