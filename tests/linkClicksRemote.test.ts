import { afterEach, describe, expect, it, vi } from 'vitest';

const neon = vi.hoisted(() => ({
  configured: true,
  rpc: vi.fn(),
}));

vi.mock('../examples/_admin/neon/config.js', () => ({
  isNeonConfigured: () => neon.configured,
}));
vi.mock('../examples/_admin/neon/client.js', () => ({
  getNeon: () => ({ rpc: neon.rpc }),
}));
vi.mock('../examples/_admin/neon/ensureAuth.js', () => ({
  ensureAuthForDataApi: async () => undefined,
}));

import { listFormLinkClicks } from '../examples/_admin/neon/linkClicksRemote.js';

afterEach(() => {
  neon.configured = true;
  neon.rpc.mockReset();
  localStorage.clear();
});

describe('listFormLinkClicks', () => {
  it('returns RPC rows for a signed-in owner or collaborator', async () => {
    neon.rpc.mockResolvedValue({
      data: [{ url: 'https://jw.org/medical', label: 'the site', clicks: 4 }],
      error: null,
    });
    await expect(listFormLinkClicks('f_abcdefghijkl')).resolves.toEqual([
      { url: 'https://jw.org/medical', label: 'the site', clicks: 4 },
    ]);
    expect(neon.rpc).toHaveBeenCalledWith('list_form_link_clicks', { p_form_id: 'f_abcdefghijkl' });
  });

  it('returns an empty list when the RPC hides the form (no access)', async () => {
    neon.rpc.mockResolvedValue({ data: [], error: null });
    await expect(listFormLinkClicks('f_otherform01')).resolves.toEqual([]);
  });

  it('returns an empty list when migration 026 is not applied yet', async () => {
    neon.rpc.mockResolvedValue({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function list_form_link_clicks' },
    });
    await expect(listFormLinkClicks('f_abcdefghijkl')).resolves.toEqual([]);
  });

  it('reads the offline studio seed', async () => {
    neon.configured = false;
    localStorage.setItem(
      'slate-link-clicks',
      JSON.stringify({
        f_e2e_links: [{ url: 'https://jw.org/medical', label: 'the site', clicks: 2 }],
      }),
    );
    await expect(listFormLinkClicks('f_e2e_links')).resolves.toEqual([
      { url: 'https://jw.org/medical', label: 'the site', clicks: 2 },
    ]);
  });
});
