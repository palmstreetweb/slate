// @vitest-environment node
/**
 * The response-emails trigger must stay declared and disabled. Omitting
 * `enabled` defaults it to on, and omitting the trigger leaves a live
 * schedule running (ADR-072 addendum, 2027-01-01).
 *
 * Read neon.ts as text: evaluating it currently fails on this checkout
 * (`preview.storage` is not a key @neon/config 1.4.2 accepts).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const neonTs = readFileSync(resolve('neon.ts'), 'utf8');

describe('Neon response-email schedule', () => {
  it('declares response-emails and leaves it disabled', () => {
    expect(neonTs).toMatch(/name:\s*'response-emails'/);
    expect(neonTs).toMatch(/cron:\s*'\*\/5 \* \* \* \*'/);
    expect(neonTs).toMatch(/functionPath:\s*'\/run'/);
    expect(neonTs).toMatch(/enabled:\s*false/);
  });

  it('does not declare any other schedule that would wake Postgres', () => {
    const names = [...neonTs.matchAll(/name:\s*'([^']+)'/g)].map((m) => m[1]);
    expect(names.filter((name) => name === 'response-emails')).toHaveLength(1);
    expect(neonTs.match(/type:\s*'schedule'/g) ?? []).toHaveLength(1);
  });

  it('keeps Vercel free of cron jobs', () => {
    const vercel = JSON.parse(readFileSync(resolve('vercel.json'), 'utf8')) as {
      crons?: unknown;
    };
    expect(vercel.crons).toBeUndefined();
  });
});
