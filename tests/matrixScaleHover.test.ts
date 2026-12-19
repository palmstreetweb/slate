import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Matrix and Scale selected cell hover contrast', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/styles/questions.css'), 'utf8');

  it('scopes matrix cell hover to unselected cells so --selected accent fill stays intact', () => {
    expect(css).toContain(
      '[data-slate-forms] .slate-matrix-cell:not(.slate-matrix-cell--selected):hover',
    );
    expect(css).not.toMatch(/\[data-slate-forms\]\s+\.slate-matrix-cell:hover\s*\{/);
  });

  it('scopes scale cell hover to unselected cells so --selected accent fill stays intact', () => {
    expect(css).toContain(
      '[data-slate-forms] .slate-scale-cell:not(.slate-scale-cell--selected):hover',
    );
    expect(css).not.toMatch(/\[data-slate-forms\]\s+\.slate-scale-cell:hover\s*\{/);
  });
});
