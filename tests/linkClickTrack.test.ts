import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../examples/_admin/neon/config.js', () => ({
  getSubmitUrl: () => 'https://submit.example/submitresponse',
}));

import { onLiveFormLinkClick, trackLiveFormLinkClick } from '../examples/_admin/linkClickTrack.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('live form link click beacon', () => {
  it('sendBeacon posts the form id and URL without blocking', () => {
    const sendBeacon = vi.fn(() => true);
    vi.stubGlobal('navigator', { sendBeacon });
    trackLiveFormLinkClick('f_abcdefghijkl', 'https://jw.org/medical', 'the site');
    expect(sendBeacon).toHaveBeenCalledTimes(1);
    const call = sendBeacon.mock.calls[0] as unknown as [string, Blob];
    const [url, blob] = call;
    expect(url).toBe('https://submit.example/submitresponse');
    expect(blob).toBeInstanceOf(Blob);
  });

  it('falls back to keepalive fetch when sendBeacon is missing', async () => {
    vi.stubGlobal('navigator', {});
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    trackLiveFormLinkClick('f_abcdefghijkl', 'mailto:hello@example.com', 'mail');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.keepalive).toBe(true);
    expect(init.method).toBe('POST');
    expect(String(init.body)).toContain('mailto:hello@example.com');
  });

  it('reads href and label from the clicked anchor and ignores preview roots', () => {
    const sendBeacon = vi.fn(() => true);
    vi.stubGlobal('navigator', { sendBeacon });
    const root = document.createElement('div');
    root.innerHTML = '<a href="tel:+15551212">call</a>';
    document.body.append(root);
    const link = root.querySelector('a')!;
    onLiveFormLinkClick({ target: link } as unknown as Event, 'f_abcdefghijkl');
    expect(sendBeacon).toHaveBeenCalledTimes(1);

    const preview = document.createElement('div');
    preview.setAttribute('data-slate-preview', '');
    preview.innerHTML = '<a href="https://jw.org/medical">site</a>';
    document.body.append(preview);
    onLiveFormLinkClick(
      { target: preview.querySelector('a') } as unknown as Event,
      'f_abcdefghijkl',
    );
    expect(sendBeacon).toHaveBeenCalledTimes(1);
    root.remove();
    preview.remove();
  });
});
