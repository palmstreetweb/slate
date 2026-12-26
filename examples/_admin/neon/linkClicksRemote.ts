/**
 * Link-click aggregation for the Responses page (ADR-080, migration 026).
 * Cloud: `list_form_link_clicks` (owners + collaborators). Offline studio:
 * `slate-link-clicks` in localStorage so the empty studio can still show the
 * section. A missing RPC (migration not applied yet) returns [].
 */

import { isNeonConfigured } from './config.js';
import { getNeon } from './client.js';
import { ensureAuthForDataApi } from './ensureAuth.js';

export type LinkClickStat = {
  url: string;
  label: string | null;
  clicks: number;
};

const LOCAL_KEY = 'slate-link-clicks';

type LocalStore = Record<string, LinkClickStat[]>;

function readLocal(formId: string): LinkClickStat[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LocalStore;
    const rows = parsed[formId];
    return Array.isArray(rows) ? rows.filter(isStat) : [];
  } catch {
    return [];
  }
}

function isStat(row: unknown): row is LinkClickStat {
  const r = row as LinkClickStat | null;
  return (
    !!r &&
    typeof r === 'object' &&
    typeof r.url === 'string' &&
    typeof r.clicks === 'number' &&
    Number.isFinite(r.clicks) &&
    r.clicks >= 0 &&
    (r.label === null || typeof r.label === 'string')
  );
}

function isMissingRpc(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  const code = e?.code ?? '';
  const msg = e?.message ?? '';
  return code === '42883' || code === 'PGRST202' || /list_form_link_clicks/i.test(msg);
}

function rowsOf(data: unknown): LinkClickStat[] {
  if (!Array.isArray(data)) return [];
  const out: LinkClickStat[] = [];
  for (const row of data) {
    if (!row || typeof row !== 'object') continue;
    const r = row as { url?: unknown; label?: unknown; clicks?: unknown };
    if (typeof r.url !== 'string' || !r.url) continue;
    const clicks = typeof r.clicks === 'number' ? r.clicks : Number(r.clicks);
    if (!Number.isFinite(clicks) || clicks < 0) continue;
    out.push({
      url: r.url,
      label: typeof r.label === 'string' && r.label ? r.label : null,
      clicks: Math.floor(clicks),
    });
  }
  return out;
}

/** Aggregated clicks for a form the signed-in user can open. */
export async function listFormLinkClicks(formId: string): Promise<LinkClickStat[]> {
  if (!formId) return [];
  if (!isNeonConfigured()) return readLocal(formId);
  try {
    await ensureAuthForDataApi();
    const { data, error } = await getNeon().rpc('list_form_link_clicks', { p_form_id: formId });
    if (error) {
      if (isMissingRpc(error)) return [];
      console.error('[slate] link clicks', error);
      return [];
    }
    return rowsOf(data);
  } catch (err) {
    if (isMissingRpc(err)) return [];
    console.error('[slate] link clicks', err);
    return [];
  }
}
