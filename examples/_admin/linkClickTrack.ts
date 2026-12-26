/**
 * Anonymous, non-blocking click beacons for live published forms (ADR-080).
 * Preview, portable links, and the editor never call this.
 */

import { getSubmitUrl } from './neon/config.js';

const MAX_LABEL = 200;

export type LinkClickPayload = {
  op: 'click';
  formId: string;
  url: string;
  label?: string;
  unlockToken?: string;
};

/** Fire-and-forget. Never throws, never blocks navigation. */
export function trackLiveFormLinkClick(
  formId: string,
  url: string,
  label: string,
  unlockToken?: string | null,
): void {
  let submitUrl: string;
  try {
    submitUrl = getSubmitUrl();
  } catch {
    return;
  }
  const payload: LinkClickPayload = {
    op: 'click',
    formId,
    url,
    ...(label.trim() ? { label: label.trim().slice(0, MAX_LABEL) } : {}),
    ...(unlockToken ? { unlockToken } : {}),
  };
  const body = JSON.stringify(payload);
  try {
    const blob = new Blob([body], { type: 'text/plain' });
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      if (navigator.sendBeacon(submitUrl, blob)) return;
    }
  } catch {
    /* fetch fallback */
  }
  try {
    void fetch(submitUrl, {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'text/plain' },
      keepalive: true,
      credentials: 'omit',
    }).catch(() => undefined);
  } catch {
    /* tracking must never break the click */
  }
}

/** Click (or keyboard activate) on a rendered phrase link inside `root`. */
export function onLiveFormLinkClick(
  event: Event,
  formId: string,
  unlockToken?: string | null,
): void {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.closest('[data-slate-preview]')) return;
  const link = target.closest('a');
  if (!link) return;
  const href = link.getAttribute('href');
  if (!href) return;
  trackLiveFormLinkClick(formId, href, link.textContent ?? '', unlockToken);
}
