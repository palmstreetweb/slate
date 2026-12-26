import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const remote = vi.hoisted(() => ({
  listFormLinkClicks: vi.fn(),
}));

vi.mock('../examples/_admin/neon/linkClicksRemote.js', () => remote);

import { LinkClicks } from '../examples/_admin/responses/LinkClicks.js';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Link Clicks card', () => {
  it('shows an empty state when nothing has been clicked', async () => {
    remote.listFormLinkClicks.mockResolvedValue([]);
    render(
      <div className="slate-rsp">
        <LinkClicks formId="f_abcdefghijkl" responses={0} />
      </div>,
    );
    expect(await screen.findByText(/No link clicks yet/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Link Clicks' })).toBeTruthy();
  });

  it('renders label, URL, clicks, and click-through vs responses', async () => {
    remote.listFormLinkClicks.mockResolvedValue([
      { url: 'https://jw.org/medical', label: 'the site', clicks: 3 },
      { url: 'mailto:hello@example.com', label: 'mail us', clicks: 1 },
    ]);
    render(
      <div className="slate-rsp">
        <LinkClicks formId="f_abcdefghijkl" responses={10} />
      </div>,
    );
    expect(await screen.findByText('the site')).toBeTruthy();
    expect(screen.getByText('https://jw.org/medical')).toBeTruthy();
    expect(screen.getByText('3 clicks')).toBeTruthy();
    expect(screen.getByText('30%')).toBeTruthy();
    expect(screen.getByText('1 click')).toBeTruthy();
    expect(screen.getByText('10%')).toBeTruthy();
  });
});
