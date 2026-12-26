/**
 * Live form collaborators row in the Share panel (ADR-077, migration 025).
 * Owners can add/remove Slate user emails; collaborators see who has access
 * and can leave the shared form. Hides cleanly if migration 025 isn't applied.
 */

'use client';

import { useEffect, useId, useState } from 'react';
import {
  addFormCollaboratorRemote,
  listFormCollaboratorsRemote,
  MAX_COLLABORATORS_PER_FORM,
  normalizeCollaboratorEmail,
  removeFormCollaboratorRemote,
  sendCollaboratorInviteRemote,
  type FormCollaborator,
} from '../neon/collaboratorsRemote.js';
import { getCurrentAuthEmailRemote } from '../neon/formsRemote.js';
import { dropSharedForm } from '../_formsStore.js';
import { useToast } from '../toast.js';
import { navigate } from '../_router.js';
import { copyText } from '../shareUrls.js';
import { playUiSound } from '../uiSounds.js';

type Props = {
  formId: string;
  sharedWithMe: boolean;
  onLeftForm?: () => void;
};

export function ShareCollaborators({ formId, sharedWithMe, onLeftForm }: Props) {
  const hintId = useId();
  const toast = useToast();
  const [supported, setSupported] = useState<boolean | null>(null);
  const [collaborators, setCollaborators] = useState<FormCollaborator[]>([]);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [removingEmail, setRemovingEmail] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSupported(null);
    setError(null);
    setAdding(false);
    setDraft('');
    void listFormCollaboratorsRemote(formId).then((res) => {
      if (cancelled) return;
      if (!res.ok || !res.supported) {
        setSupported(false);
        return;
      }
      setSupported(true);
      setCollaborators(res.collaborators);
    });
    return () => {
      cancelled = true;
    };
  }, [formId]);

  // Hide cleanly while checking or before migration 025 is applied.
  if (supported !== true) return null;

  const atLimit = collaborators.length >= MAX_COLLABORATORS_PER_FORM;

  const handleAdd = async () => {
    if (busy) return;
    const normalized = normalizeCollaboratorEmail(draft);
    if (!normalized) {
      setError('Enter a valid email address.');
      return;
    }
    setBusy(true);
    setError(null);
    const res = await addFormCollaboratorRemote(formId, normalized);
    setBusy(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    const already = collaborators.some((c) => c.email === res.email);
    setCollaborators((prev) =>
      prev.some((c) => c.email === res.email)
        ? prev
        : [...prev, { email: res.email, createdAt: new Date().toISOString() }],
    );
    setDraft('');
    setAdding(false);
    const emailed = already ? false : await sendCollaboratorInviteRemote(formId, res.email);
    toast.push({
      title: 'Collaborator added',
      detail: emailed
        ? `${res.email} can now edit this form and view its responses. We sent them an invite.`
        : `${res.email} can now edit this form and view its responses when signed into Slate.`,
      tone: 'success',
      sound: 'success',
    });
  };

  const handleRemove = async (email: string) => {
    if (removingEmail) return;
    setRemovingEmail(email);
    setError(null);
    const res = await removeFormCollaboratorRemote(formId, email);
    setRemovingEmail(null);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setCollaborators((prev) => prev.filter((c) => c.email !== email));
    toast.push({
      title: 'Collaborator removed',
      detail: `${email} no longer has access to this form.`,
      tone: 'info',
      sound: 'tap',
    });
  };

  const handleLeave = async () => {
    const myEmail = getCurrentAuthEmailRemote();
    if (!myEmail || removingEmail) return;
    setRemovingEmail(myEmail);
    setError(null);
    const res = await removeFormCollaboratorRemote(formId, myEmail);
    setRemovingEmail(null);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    dropSharedForm(formId);
    toast.push({
      title: 'Left shared form',
      detail: 'It has been removed from your forms list.',
      tone: 'info',
      sound: 'tap',
    });
    onLeftForm?.();
    if (typeof window !== 'undefined' && window.location.pathname.startsWith(`/forms/${formId}`)) {
      navigate('/');
    }
  };

  const handleCopyEditLink = async () => {
    const url =
      typeof window !== 'undefined'
        ? `${window.location.origin}/forms/${formId}/edit`
        : `/forms/${formId}/edit`;
    const ok = await copyText(url);
    if (ok) {
      playUiSound('copy');
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
    }
  };

  if (sharedWithMe) {
    const myEmail = getCurrentAuthEmailRemote();
    return (
      <section className="slate-share-lock slate-share-collab" aria-label="Shared with you">
        <div className="slate-share-lock-row">
          <span className="slate-share-lock-label">
            <PeopleGlyph />
            Shared with you
          </span>
          {myEmail ? (
            <button
              type="button"
              className="slate-share-lock-link"
              disabled={removingEmail !== null}
              onClick={() => void handleLeave()}
            >
              {removingEmail ? 'Leaving…' : 'Leave'}
            </button>
          ) : null}
        </div>
        <p className="slate-share-lock-hint">
          You can edit this form, republish changes, and view responses. Only the owner can delete
          it or manage collaborators.
        </p>
        {error ? (
          <p className="slate-share-lock-error" role="alert">
            {error}
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <section className="slate-share-lock slate-share-collab" aria-label="Collaborators">
      <div className="slate-share-lock-row">
        <span className="slate-share-lock-label">
          <PeopleGlyph />
          Collaborators
          {collaborators.length > 0 ? ` (${collaborators.length})` : ''}
        </span>
        <span className="slate-share-lock-actions">
          {collaborators.length > 0 ? (
            <button
              type="button"
              className="slate-share-lock-link"
              onClick={() => void handleCopyEditLink()}
            >
              {linkCopied ? 'Copied link' : 'Copy edit link'}
            </button>
          ) : null}
          {!adding && !atLimit ? (
            <button
              type="button"
              className="slate-share-lock-link"
              onClick={() => {
                setAdding(true);
                setError(null);
              }}
            >
              Add person
            </button>
          ) : null}
        </span>
      </div>

      {adding ? (
        <form
          className="slate-share-lock-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void handleAdd();
          }}
        >
          <input
            className="slate-input slate-share-lock-input"
            type="email"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setError(null);
            }}
            placeholder="colleague@example.com"
            aria-label="Collaborator email"
            aria-describedby={hintId}
            aria-invalid={error ? true : undefined}
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
          />
          <button
            type="submit"
            className="slate-btn slate-btn--primary slate-btn--compact"
            disabled={busy || draft.trim().length === 0}
          >
            {busy ? 'Adding…' : 'Add'}
          </button>
          <button
            type="button"
            className="slate-share-lock-link"
            onClick={() => {
              setAdding(false);
              setDraft('');
              setError(null);
            }}
          >
            Cancel
          </button>
        </form>
      ) : null}

      {collaborators.length > 0 ? (
        <ul className="slate-share-collab-list">
          {collaborators.map((c) => (
            <li key={c.email} className="slate-share-collab-item">
              <span className="slate-share-collab-email">{c.email}</span>
              <button
                type="button"
                className="slate-share-lock-link"
                disabled={removingEmail !== null}
                onClick={() => void handleRemove(c.email)}
                aria-label={`Remove ${c.email}`}
              >
                {removingEmail === c.email ? 'Removing…' : 'Remove'}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {error ? (
        <p className="slate-share-lock-error" role="alert" id={hintId}>
          {error}
        </p>
      ) : adding || collaborators.length > 0 ? (
        <p className="slate-share-lock-hint" id={hintId}>
          Anyone with a Slate account on that email can edit this form and view responses.
        </p>
      ) : null}
    </section>
  );
}

function PeopleGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden>
      <circle cx="6" cy="5.25" r="2.25" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M1.75 13c.4-2.1 2.15-3.25 4.25-3.25S9.85 10.9 10.25 13"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="11.25" cy="6" r="1.75" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M11.25 9.75c1.45 0 2.6.85 3 2.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
