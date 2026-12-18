/**
 * The form's name in the studio Live Preview reads like on the public page
 * (2026-12-18). The studio styles its own header logo with
 * `[data-slate-forms][data-theme-name='slate'] .slate-brand`; that also
 * reached the previewed form's name (a nested [data-slate-forms]), dropped
 * its page-color patch and painted it in the studio's light ink: nearly
 * invisible on Sunset. Every such rule must stop at the preview.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const files = ['examples/_admin/_adminTheme.css', 'examples/_admin/slateMotion.css'];

describe('studio brand rules stay out of the form preview', () => {
  it.each(files)('%s', (file) => {
    const css = readFileSync(resolve(__dirname, '..', file), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    );
    const re = /\[data-slate-forms\]\[data-theme-name='slate'\]\s+\.slate-brand(?![-\w])/g;
    const rules = [...css.matchAll(re)];
    expect(rules.length).toBeGreaterThan(0);
    for (const m of rules) {
      const after = css.slice(m.index! + m[0].length, m.index! + m[0].length + 60);
      expect(after, m[0]).toMatch(
        /^:not\(:is\(\.slate-canvas-frame, \.slate-preview\) \.slate-brand\)/,
      );
    }
  });
});
