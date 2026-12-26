/** @vitest-environment node */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(resolve('neon/migrations/026_form_link_clicks.sql'), 'utf8');

describe('026_form_link_clicks.sql access control', () => {
  it('forces RLS and grants the table to nobody on the Data API', () => {
    expect(sql).toMatch(/force row level security/);
    expect(sql).toMatch(/revoke all on public\.form_link_clicks from public, authenticated, anonymous/);
    expect(sql).not.toMatch(/grant (select|insert|all) on public\.form_link_clicks/i);
  });

  it('lets only authenticated owners and collaborators read aggregates', () => {
    expect(sql).toMatch(/can_access_form\(p_form_id\)/);
    expect(sql).toMatch(
      /grant execute on function public\.list_form_link_clicks\(text\) to authenticated/,
    );
    expect(sql).toMatch(
      /revoke all on function public\.list_form_link_clicks\(text\) from public, anonymous/,
    );
  });
});
