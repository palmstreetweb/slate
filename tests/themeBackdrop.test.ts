/**
 * Theme art fills the screen on a long question (2026-12-18).
 *
 * The decoration was `position: absolute; inset: 0` in the form box. In the
 * studio preview that box is the scroller, so the art covered the first screen
 * of a long question and scrolled away with it: a hard line across the page
 * (Sunset, Midnight, Swiss, Riso, Memphis, Constellation, Bloom, Editorial's
 * grain, Mono). Now it is a sticky, scrollport-tall backdrop that takes no room.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../src/styles/base.css'), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

/** The rule for `selector` that declares `has` (a selector can recur in @supports). */
function lastRule(selector: string, has = ''): string {
  let at = css.lastIndexOf(`${selector} {`);
  while (at > 0 && !css.slice(at, css.indexOf('}', at)).includes(has))
    at = css.lastIndexOf(`${selector} {`, at - 1);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
}

describe('theme backdrop', () => {
  it('the art and the grain stick to the top, one scrollport tall, and take no room', () => {
    const r = lastRule('[data-slate-forms] > :is(.slate-decoration, .slate-grain)', 'position');
    expect(r).toContain('position: sticky');
    expect(r).toContain('top: 0');
    expect(r).toContain('height: var(--slate-backdrop-h)');
    expect(r).toContain('margin-bottom: calc(-1 * var(--slate-backdrop-h))');
  });

  it('the backdrop rule comes after the older absolute rules, so it wins the tie', () => {
    const sticky = css.indexOf('[data-slate-forms] > :is(.slate-decoration, .slate-grain) {');
    expect(sticky).toBeGreaterThan(css.lastIndexOf('[data-slate-forms] .slate-decoration {'));
    expect(sticky).toBeGreaterThan(css.lastIndexOf('[data-slate-forms] .slate-grain {'));
  });

  it('the form box clips instead of becoming a scroller sticky cannot stick in', () => {
    expect(lastRule('[data-slate-forms]:has(> .slate-decoration, > .slate-grain)')).toContain(
      'overflow: clip',
    );
  });

  it('the studio preview sizes the art to its own scrolling box', () => {
    expect(lastRule('[data-slate-forms][data-slate-preview]')).toContain('container-type: size');
    expect(
      lastRule('[data-slate-forms][data-slate-preview] > :is(.slate-decoration, .slate-grain)'),
    ).toContain('--slate-backdrop-h: 100cqh');
  });
});
