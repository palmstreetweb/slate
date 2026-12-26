/** @vitest-environment node */
import { describe, expect, it } from 'vitest';
import {
  clampClickLabel,
  hrefsInSchema,
  normalizeClickUrl,
  schemaHasHref,
} from '../neon/functions/submit-response/linkClick.js';
import { clickThroughPct } from '../examples/_admin/linkClickStats.js';

const SCHEMA = {
  questions: [
    {
      id: 'welcome',
      type: 'welcome',
      subtitle: 'Read [[h=https%3A%2F%2Fjw.org%2Fmedical:the site]] first.',
    },
    {
      id: 'thanks',
      type: 'thanks',
      title: 'Thanks',
      subtitle:
        'Write [[h=mailto%3Ahello%40example.com:us]] or call [[h=tel%3A%2B15551212:this number]].',
    },
  ],
};

describe('link click URL rules (ADR-080)', () => {
  it('accepts https, http, mailto, and tel', () => {
    expect(normalizeClickUrl('https://jw.org/medical')).toBe('https://jw.org/medical');
    expect(normalizeClickUrl('http://example.com/a')).toBe('http://example.com/a');
    expect(normalizeClickUrl('mailto:hello@example.com')).toBe('mailto:hello@example.com');
    expect(normalizeClickUrl('tel:+15551212')).toBe('tel:+15551212');
  });

  it('refuses javascript, data, and junk', () => {
    expect(normalizeClickUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeClickUrl('data:text/html,hi')).toBeNull();
    expect(normalizeClickUrl('https://')).toBeNull();
    expect(normalizeClickUrl('')).toBeNull();
    expect(normalizeClickUrl(12)).toBeNull();
  });

  it('reads phrase hrefs out of a published schema and ignores other strings', () => {
    const hrefs = hrefsInSchema(SCHEMA);
    expect(hrefs.has('https://jw.org/medical')).toBe(true);
    expect(hrefs.has('mailto:hello@example.com')).toBe(true);
    expect(hrefs.has('tel:+15551212')).toBe(true);
    expect(schemaHasHref(SCHEMA, 'https://jw.org/medical')).toBe(true);
    expect(schemaHasHref(SCHEMA, 'https://evil.example/phish')).toBe(false);
  });

  it('clamps labels and drops empty ones', () => {
    expect(clampClickLabel('  the site  ')).toBe('the site');
    expect(clampClickLabel('')).toBeNull();
    expect(clampClickLabel('x'.repeat(250))?.length).toBe(200);
  });

  it('click-through is clicks over responses, or null with no responses', () => {
    expect(clickThroughPct(3, 10)).toBe(30);
    expect(clickThroughPct(1, 3)).toBe(33);
    expect(clickThroughPct(2, 0)).toBeNull();
  });
});
