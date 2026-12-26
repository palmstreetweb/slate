import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const api = vi.hoisted(() => ({
  fetchPublishedFormBySlug: vi.fn(),
  unlockPublicForm: vi.fn(),
  submitPublicResponse: vi.fn(),
  fetchSlotsLeft: vi.fn(),
}));

vi.mock('../examples/_admin/neon/publicApi.js', async (importOriginal) => ({
  ...(await importOriginal<typeof PublicApi>()),
  ...api,
}));
vi.mock('../examples/_admin/neon/config.js', () => ({
  isNeonConfigured: () => true,
  getSubmitUrl: () => 'https://submit.example/submitresponse',
}));
vi.mock('../examples/_admin/shell/LoadingScreen.js', () => ({
  LoadingScreen: () => <p>loading</p>,
}));
vi.mock('../examples/_admin/hostFileUpload.js', () => ({ hostFileUpload: vi.fn() }));
vi.mock('../examples/_admin/resolveUploadMeta.js', () => ({ resolveUploadMeta: vi.fn() }));

import type * as PublicApi from '../examples/_admin/neon/publicApi.js';
import { PublicFill } from '../examples/_admin/pages/PublicFill.js';

const schema = {
  brand: { name: 'Study' },
  theme: 'classic',
  themeMode: 'light',
  questions: [
    {
      id: 'welcome',
      type: 'welcome',
      title: 'Welcome',
      subtitle:
        'Open [[h=https%3A%2F%2Fjw.org%2Fmedical:the site]], [[h=mailto%3Ahello%40example.com:mail us]], or [[h=tel%3A%2B15551212:call]].',
      cta: 'Start',
    },
    { id: 'thanks', type: 'thanks', title: 'Thanks' },
  ],
};

beforeEach(() => {
  api.fetchPublishedFormBySlug.mockResolvedValue({
    id: 'f_abcdefghijkl',
    name: 'Study',
    slug: '11223344',
    locked: false,
    schema,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('PublicFill link clicks', () => {
  it('beacons https, mailto, and tel clicks and leaves the href intact', async () => {
    const sendBeacon = vi.fn(() => true);
    vi.stubGlobal('navigator', { ...navigator, sendBeacon });
    const user = userEvent.setup();
    render(<PublicFill slug="11223344" />);
    const site = await screen.findByRole('link', { name: 'the site' });
    expect(site).toHaveAttribute('href', 'https://jw.org/medical');
    await user.click(site);
    await user.click(screen.getByRole('link', { name: 'mail us' }));
    await user.click(screen.getByRole('link', { name: 'call' }));
    await waitFor(() => expect(sendBeacon).toHaveBeenCalledTimes(3));
    const bodies = await Promise.all(
      sendBeacon.mock.calls.map(async (call) =>
        JSON.parse(await (call as unknown as [string, Blob])[1].text()),
      ),
    );
    expect(bodies.map((b) => b.url)).toEqual([
      'https://jw.org/medical',
      'mailto:hello@example.com',
      'tel:+15551212',
    ]);
    expect(bodies.every((b) => b.op === 'click' && b.formId === 'f_abcdefghijkl')).toBe(true);
  });
});
