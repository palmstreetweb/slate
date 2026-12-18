/**
 * Aurora decoration — soft gradient glows behind gradient/dark themes
 * (Sunset, Midnight), one composition per step.
 *
 * Drift + breathe (2026-12-18, ADR-076): three persistent glows glide to the
 * next step's spots, sizes and colors (1.8s), then take one slow breath
 * (under 5s, WCAG 2.2.2: no motion that runs on by itself) and rest. Before,
 * whole pictures cross-faded: both showed at once, then the old one vanished
 * with a pop. Each glow is a radial gradient on an HTML layer, so only
 * transform, opacity and one registered color animate: no blur is redrawn.
 * Calm motion: the glows just move, with no transition or breath.
 *
 * Fills read the `--slate-deco-1/2/3` tokens (per theme + mode, tokens.css).
 */

'use client';

import type { CSSProperties } from 'react';

type Glow = { x: number; y: number; r: number; c: 1 | 2 | 3; o: number };

/**
 * One composition per step, on a 1080-unit square that covers the screen:
 * 0 the welcome (two distant glows), 7 the thanks (one warm hero glow).
 */
const SCENES: ReadonlyArray<ReadonlyArray<Glow>> = [
  [
    { x: 850, y: 220, r: 360, c: 1, o: 0.55 },
    { x: 180, y: 920, r: 300, c: 2, o: 0.45 },
  ],
  [
    { x: 180, y: 200, r: 320, c: 2, o: 0.5 },
    { x: 950, y: 780, r: 380, c: 3, o: 0.45 },
  ],
  [
    { x: 540, y: -40, r: 340, c: 1, o: 0.5 },
    { x: 120, y: 640, r: 260, c: 3, o: 0.4 },
    { x: 980, y: 980, r: 240, c: 2, o: 0.4 },
  ],
  [
    { x: 1000, y: 120, r: 300, c: 2, o: 0.5 },
    { x: 60, y: 540, r: 360, c: 1, o: 0.5 },
  ],
  [
    { x: 300, y: 300, r: 280, c: 3, o: 0.45 },
    { x: 860, y: 620, r: 360, c: 1, o: 0.5 },
  ],
  [
    { x: 540, y: 980, r: 380, c: 2, o: 0.5 },
    { x: 940, y: 180, r: 260, c: 3, o: 0.4 },
  ],
  [
    { x: 120, y: 120, r: 300, c: 1, o: 0.5 },
    { x: 980, y: 980, r: 340, c: 2, o: 0.45 },
    { x: 560, y: 520, r: 200, c: 3, o: 0.35 },
  ],
  [
    { x: 540, y: 360, r: 420, c: 1, o: 0.55 },
    { x: 540, y: 980, r: 280, c: 3, o: 0.4 },
  ],
];

/** The glow's box, in square units; each glow scales it to its own size. */
const BASE = 1040;

function sceneAt(step: number): ReadonlyArray<Glow> {
  return SCENES[((step % SCENES.length) + SCENES.length) % SCENES.length]!;
}

function glowVars(g: Glow): CSSProperties {
  return {
    // A blurred circle of radius r reached about r + 160 (blur 80).
    ['--slate-glow-x' as string]: String((g.x / 1080) * 100),
    ['--slate-glow-y' as string]: String((g.y / 1080) * 100),
    ['--slate-glow-k' as string]: String(((g.r + 160) * 2) / BASE),
    ['--slate-glow-col' as string]: `var(--slate-deco-${g.c})`,
    opacity: g.o,
  };
}

type Props = {
  /** Index of the current step in the visible-questions list. */
  step: number;
};

export function AuroraDecoration({ step }: Props) {
  const scene = sceneAt(step);
  // The breath restarts on each step by swapping between two identical
  // keyframes (a remount would cut the glide short).
  const breath = step % 2 === 0 ? 'a' : 'b';
  return (
    <div
      className="slate-decoration slate-aurora"
      aria-hidden="true"
      data-testid="slate-aurora-decoration"
    >
      <div className="slate-aurora-sky">
        {[0, 1, 2].map((j) => {
          // A two-glow scene parks the third on a neighbor, invisible.
          const g = scene[j] ?? { ...scene[j % scene.length]!, o: 0 };
          return (
            <div key={j} className={`slate-aurora-breath slate-aurora-breath--${j}${breath}`}>
              <div className="slate-aurora-glow" style={glowVars(g)} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
