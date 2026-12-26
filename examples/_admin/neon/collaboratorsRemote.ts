/**
 * Live form collaborators RPC client (ADR-077, migration 025).
 * Degrades cleanly if migration 025 has not been applied or the Data API
 * schema cache has not refreshed yet.
 */

import { getInviteSendUrl, getNeon } from './client.js';
import { ensureAuthForDataApi } from './ensureAuth.js';
import { formatNeonError, userNeonError } from './neonError.js';

export type FormCollaborator = {
  email: string;
  createdAt: string;
};

export const MAX_COLLABORATORS_PER_FORM = 20;

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function normalizeCollaboratorEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || !EMAIL_RE.test(email)) return null;
  return email;
}

/** True when migration 025 isn't applied or PostgREST hasn't refreshed its schema cache. */
export function isMissingCollaboratorRpc(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  const code = e?.code ?? '';
  const msg = e?.message ?? '';
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    /list_form_collaborators|add_form_collaborator|remove_form_collaborator/i.test(msg)
  );
}

function collaboratorErrorMessage(
  err: unknown,
  fallbackAction: 'load' | 'save' | 'delete',
): string {
  const raw = formatNeonError(err, '');
  if (/COLLABORATOR_SELF/i.test(raw)) return 'You already own this form.';
  if (/COLLABORATOR_LIMIT/i.test(raw)) {
    return `You can add up to ${MAX_COLLABORATORS_PER_FORM} collaborators per form.`;
  }
  if (/COLLABORATOR_INVALID_EMAIL/i.test(raw)) return 'Enter a valid email address.';
  if (/form not found/i.test(raw)) return 'Only the form owner can manage collaborators.';
  return userNeonError(err, fallbackAction);
}

export async function listFormCollaboratorsRemote(
  formId: string,
): Promise<
  | { ok: true; supported: true; collaborators: FormCollaborator[] }
  | { ok: true; supported: false; collaborators: [] }
  | { ok: false; message: string }
> {
  try {
    await ensureAuthForDataApi();
    const { data, error } = await getNeon().rpc('list_form_collaborators', {
      p_form_id: formId,
    });
    if (error) {
      if (isMissingCollaboratorRpc(error)) {
        return { ok: true, supported: false, collaborators: [] };
      }
      throw error;
    }
    const rows = Array.isArray(data) ? data : [];
    const collaborators: FormCollaborator[] = [];
    for (const item of rows) {
      if (!item || typeof item !== 'object') continue;
      const { email, created_at } = item as { email?: unknown; created_at?: unknown };
      if (typeof email !== 'string' || !email) continue;
      collaborators.push({
        email,
        createdAt: typeof created_at === 'string' ? created_at : '',
      });
    }
    return { ok: true, supported: true, collaborators };
  } catch (err) {
    if (isMissingCollaboratorRpc(err)) {
      return { ok: true, supported: false, collaborators: [] };
    }
    console.warn('[slate] list_form_collaborators failed:', formatNeonError(err, 'unknown error'));
    return { ok: false, message: collaboratorErrorMessage(err, 'load') };
  }
}

export async function addFormCollaboratorRemote(
  formId: string,
  rawEmail: string,
): Promise<{ ok: true; email: string } | { ok: false; message: string }> {
  const email = normalizeCollaboratorEmail(rawEmail);
  if (!email) return { ok: false, message: 'Enter a valid email address.' };
  try {
    await ensureAuthForDataApi();
    const { data, error } = await getNeon().rpc('add_form_collaborator', {
      p_form_id: formId,
      p_email: email,
    });
    if (error) throw error;
    return { ok: true, email: typeof data === 'string' && data ? data : email };
  } catch (err) {
    console.warn('[slate] add_form_collaborator failed:', formatNeonError(err, 'unknown error'));
    return { ok: false, message: collaboratorErrorMessage(err, 'save') };
  }
}

/**
 * Ask invitesend to email the person who was just added. A missing URL, a
 * network error, or a Function failure does not undo the collaborator row:
 * they can still open the form once they sign in. Returns whether mail went out.
 */
export async function sendCollaboratorInviteRemote(
  formId: string,
  rawEmail: string,
): Promise<boolean> {
  const email = normalizeCollaboratorEmail(rawEmail);
  if (!email) return false;
  try {
    const url = getInviteSendUrl();
    if (!url) return false;
    const { accessToken } = await ensureAuthForDataApi();
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ formId, email }),
    });
    return res.ok;
  } catch (err) {
    console.warn('[slate] invite email failed:', formatNeonError(err, 'unknown error'));
    return false;
  }
}

export async function removeFormCollaboratorRemote(
  formId: string,
  rawEmail: string,
): Promise<{ ok: true; removed: boolean } | { ok: false; message: string }> {
  const email = normalizeCollaboratorEmail(rawEmail);
  if (!email) return { ok: false, message: 'Enter a valid email address.' };
  try {
    await ensureAuthForDataApi();
    const { data, error } = await getNeon().rpc('remove_form_collaborator', {
      p_form_id: formId,
      p_email: email,
    });
    if (error) throw error;
    return { ok: true, removed: data === true };
  } catch (err) {
    console.warn('[slate] remove_form_collaborator failed:', formatNeonError(err, 'unknown error'));
    return { ok: false, message: collaboratorErrorMessage(err, 'delete') };
  }
}
