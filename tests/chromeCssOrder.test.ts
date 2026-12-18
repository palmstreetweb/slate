/**
 * Base chrome CSS loads in the entry, never from an app bundle (2026-12-18).
 *
 * publicChrome.css holds the base `.slate-btn` (padding 8px 16px). When the
 * public, studio and motion bundles each imported it, the build put it in a
 * shared chunk that production linked AFTER the studio's own CSS, so the base
 * rule beat every same-specificity modifier: `.slate-btn--icon`'s padding: 0
 * lost and Refresh / Settings / Feedback icons were squeezed to 2px dots;
 * --ghost, --danger, --compact and --new lost their colours and sizes. Dev
 * mode loads CSS in import order, so only a built deploy showed it. Entry CSS
 * is linked first in index.html, so each bundle's overrides win whatever the
 * chunking does.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) =>
  readFileSync(resolve(__dirname, '..', p), 'utf8').replace(/\/\/.*$/gm, '');

const BASE = ['slateChromeTokens.css', 'toggle.css', 'publicChrome.css'];
const APPS = ['examples/studioApp.tsx', 'examples/publicApp.tsx', 'examples/motionApp.tsx'];

describe('base chrome CSS order', () => {
  it('the entry imports the base chrome, tokens first and buttons last', () => {
    const main = read('examples/main.tsx');
    const at = BASE.map((f) => main.indexOf(`${f}';`));
    for (const [i, pos] of at.entries()) expect(pos, `${BASE[i]} in main.tsx`).toBeGreaterThan(0);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('no app bundle imports it again (that is what made it a late shared chunk)', () => {
    for (const app of APPS) {
      const src = read(app);
      for (const f of BASE) expect(src, `${app} imports ${f}`).not.toContain(`${f}';`);
    }
  });

  it('the side rails leave room under the fixed Settings / Feedback buttons', () => {
    const css = readFileSync(resolve(__dirname, '../examples/_admin/_adminTheme.css'), 'utf8');
    expect(css).toMatch(/\.slate-editor \.slate-rail \{\s*padding-bottom: 72px;/);
  });
});
