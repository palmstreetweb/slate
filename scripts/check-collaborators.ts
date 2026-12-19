/**
 * Branch harness for ADR-077 (live form collaborators): applies 025 to a
 * THROWAWAY Neon branch, exercises real Postgres RLS + SECURITY DEFINER RPCs
 * across 3 authenticated identities (owner, collaborator, stranger) plus
 * anonymous, verifies rollback + re-apply, and cleans up after itself.
 *
 *   CONFIRM_BRANCH=1 DATABASE_URL=<branch neondb_owner> npx vite-node scripts/check-collaborators.ts
 *
 * DATABASE_URL must never be production: the host must not contain PROD_ENDPOINT
 * (default ep-misty-snow).
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const PROD_ENDPOINT = process.env.PROD_ENDPOINT || 'ep-misty-snow';

function refuseUnlessBranch(): string {
  const url = process.env.DATABASE_URL;
  if (process.env.CONFIRM_BRANCH !== '1') {
    throw new Error('Set CONFIRM_BRANCH=1 (throwaway branch only).');
  }
  if (!url) throw new Error('DATABASE_URL is required.');
  const host = new URL(url).hostname;
  if (host.includes(PROD_ENDPOINT)) {
    throw new Error('Refusing: DATABASE_URL points at production.');
  }
  return url;
}

const DB_URL = refuseUnlessBranch();
const db = new pg.Pool({ connectionString: DB_URL, max: 6 });

const OWNER = { sub: 'u_s25_owner', email: 'owner-s25@example.com' };
const COLLAB = { sub: 'u_s25_collab', email: 'collab-s25@example.com' };
const COLLAB2 = { sub: 'u_s25_collab2', email: 'collab2-s25@example.com' };
const STRANGER = { sub: 'u_s25_stranger', email: 'stranger-s25@example.com' };
const FORM_ID = 'f_s25collab001';
const SUB_ID = 's_s25collab001';

const schema = {
  brand: { name: 'Collab Harness' },
  theme: 'swiss',
  themeMode: 'toggle',
  questions: [{ id: 'q1', type: 'short_text', title: 'Hello?' }],
};

async function asRole(
  role: 'authenticated' | 'anonymous',
  user: { sub: string; email: string } | null,
  sql: string,
  params: unknown[] = [],
) {
  const c = await db.connect();
  try {
    await c.query('select auth.user_id()');
    await c.query('begin');
    await c.query(`set local role ${role}`);
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify(user ? { sub: user.sub, email: user.email, role } : { role }),
    ]);
    const r = await c.query(sql, params);
    await c.query('commit');
    return r;
  } catch (err) {
    await c.query('rollback').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}

async function sqlError(
  fn: () => Promise<unknown>,
): Promise<{ code: string; message: string } | null> {
  try {
    await fn();
    return null;
  } catch (err) {
    const e = err as { code?: string; message?: string };
    return { code: e.code ?? 'error', message: e.message ?? '' };
  }
}

function rollbackSql(): string {
  const text = readFileSync(resolve('neon/migrations/025_form_collaborators.sql'), 'utf8');
  const block = text.slice(text.indexOf('-- Rollback'));
  return block
    .split('\n')
    .filter((l) => l.startsWith('-- '))
    .map((l) => l.slice(3))
    .filter((l) => !l.startsWith('Rollback'))
    .join('\n');
}

async function cleanup() {
  await db.query(`delete from public.submissions where form_id = $1`, [FORM_ID]);
  await db.query(`delete from public.forms where id = $1`, [FORM_ID]);
  await db
    .query(`delete from public.retired_slugs where owner_id = $1`, [OWNER.sub])
    .catch(() => {});
}

let passed = 0;
let failed = 0;

async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}:`, err instanceof Error ? err.message : err);
  }
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function main() {
  const migrationSql = readFileSync(resolve('neon/migrations/025_form_collaborators.sql'), 'utf8');
  await db.query(migrationSql);
  await cleanup();

  // Seed 1 form + 1 submission owned by OWNER
  const slug = String(10_000_000 + Math.floor(Math.random() * 89_999_999));
  await asRole(
    'authenticated',
    OWNER,
    `insert into public.forms (id, name, slug, schema, published_schema, status)
     values ($1, 'Collab Test Form', $2, $3::jsonb, $3::jsonb, 'published')`,
    [FORM_ID, slug, JSON.stringify(schema)],
  );
  await db.query(
    `insert into public.submissions (id, form_id, answers, meta)
     values ($1, $2, '{"q1":"initial"}'::jsonb, '{}'::jsonb)`,
    [SUB_ID, FORM_ID],
  );

  await check(
    '1. Direct table access to form_collaborators is denied for authenticated & anonymous',
    async () => {
      const e1 = await sqlError(() =>
        asRole('authenticated', OWNER, 'select * from public.form_collaborators'),
      );
      const e2 = await sqlError(() =>
        asRole('anonymous', null, 'select * from public.form_collaborators'),
      );
      assert(e1?.code === '42501', `expected 42501 for authenticated, got ${e1?.code}`);
      assert(e2?.code === '42501', `expected 42501 for anonymous, got ${e2?.code}`);
    },
  );

  await check(
    '2. Before invite: collaborator and stranger see 0 forms & 0 submissions',
    async () => {
      const fCollab = await asRole(
        'authenticated',
        COLLAB,
        'select id from public.forms where id = $1',
        [FORM_ID],
      );
      const sCollab = await asRole(
        'authenticated',
        COLLAB,
        'select id from public.submissions where form_id = $1',
        [FORM_ID],
      );
      const fStranger = await asRole(
        'authenticated',
        STRANGER,
        'select id from public.forms where id = $1',
        [FORM_ID],
      );
      assert(fCollab.rowCount === 0, 'collaborator should not see form before invite');
      assert(sCollab.rowCount === 0, 'collaborator should not see submissions before invite');
      assert(fStranger.rowCount === 0, 'stranger should not see form');
    },
  );

  await check(
    '3. add_form_collaborator validates email, blocks self-invite, and blocks non-owners',
    async () => {
      const badEmail = await sqlError(() =>
        asRole('authenticated', OWNER, 'select public.add_form_collaborator($1, $2)', [
          FORM_ID,
          'not-an-email',
        ]),
      );
      assert(
        badEmail?.message.includes('COLLABORATOR_INVALID_EMAIL'),
        `expected invalid email, got ${badEmail?.message}`,
      );

      const selfInvite = await sqlError(() =>
        asRole('authenticated', OWNER, 'select public.add_form_collaborator($1, $2)', [
          FORM_ID,
          OWNER.email.toUpperCase(),
        ]),
      );
      assert(
        selfInvite?.message.includes('COLLABORATOR_SELF'),
        `expected self invite error, got ${selfInvite?.message}`,
      );

      const nonOwner = await sqlError(() =>
        asRole('authenticated', STRANGER, 'select public.add_form_collaborator($1, $2)', [
          FORM_ID,
          COLLAB.email,
        ]),
      );
      assert(nonOwner?.code === '42501', `expected 42501 for non-owner, got ${nonOwner?.code}`);
    },
  );

  await check(
    '4. Owner invites collaborator (normalized) and both can list collaborators',
    async () => {
      const added = await asRole(
        'authenticated',
        OWNER,
        'select public.add_form_collaborator($1, $2) as email',
        [FORM_ID, `  ${COLLAB.email.toUpperCase()}  `],
      );
      assert(
        added.rows[0]?.email === COLLAB.email,
        `expected normalized email, got ${added.rows[0]?.email}`,
      );

      const ownerList = await asRole(
        'authenticated',
        OWNER,
        'select email from public.list_form_collaborators($1)',
        [FORM_ID],
      );
      const collabList = await asRole(
        'authenticated',
        COLLAB,
        'select email from public.list_form_collaborators($1)',
        [FORM_ID],
      );
      const strangerList = await asRole(
        'authenticated',
        STRANGER,
        'select email from public.list_form_collaborators($1)',
        [FORM_ID],
      );
      assert(ownerList.rowCount === 1, 'owner should see 1 collaborator');
      assert(collabList.rowCount === 1, 'collaborator should see 1 collaborator');
      assert(strangerList.rowCount === 0, 'stranger should see 0 collaborators (no oracle)');
    },
  );

  await check(
    '5. Collaborator can read & edit form and view/manage responses; stranger still blocked',
    async () => {
      const fCollab = await asRole(
        'authenticated',
        COLLAB,
        'select id, owner_id from public.forms where id = $1',
        [FORM_ID],
      );
      assert(
        fCollab.rowCount === 1 && fCollab.rows[0]?.owner_id === OWNER.sub,
        'collaborator should see form',
      );

      await asRole(
        'authenticated',
        COLLAB,
        `update public.forms set name = 'Edited By Collaborator', owner_id = $2 where id = $1`,
        [FORM_ID, COLLAB.sub],
      );
      const afterEdit = await asRole(
        'authenticated',
        OWNER,
        'select name, owner_id from public.forms where id = $1',
        [FORM_ID],
      );
      assert(
        afterEdit.rows[0]?.name === 'Edited By Collaborator',
        'collaborator edit should persist',
      );
      assert(
        afterEdit.rows[0]?.owner_id === OWNER.sub,
        'owner_id must stay frozen on collaborator edit',
      );

      const subs = await asRole(
        'authenticated',
        COLLAB,
        'select id from public.submissions where form_id = $1',
        [FORM_ID],
      );
      assert(subs.rowCount === 1, 'collaborator should read submissions');

      const strangerSubs = await asRole(
        'authenticated',
        STRANGER,
        'select id from public.submissions where form_id = $1',
        [FORM_ID],
      );
      assert(strangerSubs.rowCount === 0, 'stranger must still see 0 submissions');
    },
  );

  await check(
    '6. Owner-only guards: collaborator cannot trash, delete, set password, or remove others',
    async () => {
      // Attempt to trash form via UPDATE deleted_at
      await asRole(
        'authenticated',
        COLLAB,
        'update public.forms set deleted_at = now() where id = $1',
        [FORM_ID],
      );
      const afterTrashAttempt = await asRole(
        'authenticated',
        OWNER,
        'select deleted_at from public.forms where id = $1',
        [FORM_ID],
      );
      assert(
        afterTrashAttempt.rows[0]?.deleted_at === null,
        'collaborator must not be able to set deleted_at',
      );

      // Attempt DELETE
      const del = await asRole('authenticated', COLLAB, 'delete from public.forms where id = $1', [
        FORM_ID,
      ]);
      assert(del.rowCount === 0, 'collaborator DELETE must affect 0 rows');

      // Attempt owner-only RPCs
      const pwErr = await sqlError(() =>
        asRole('authenticated', COLLAB, 'select public.set_form_fill_password($1, $2)', [
          FORM_ID,
          'secret123',
        ]),
      );
      assert(
        pwErr?.code === '42501',
        `collaborator fill password must fail 42501, got ${pwErr?.code}`,
      );

      // Invite second collaborator as owner, then verify COLLAB cannot remove COLLAB2
      await asRole('authenticated', OWNER, 'select public.add_form_collaborator($1, $2)', [
        FORM_ID,
        COLLAB2.email,
      ]);
      const rmOther = await sqlError(() =>
        asRole('authenticated', COLLAB, 'select public.remove_form_collaborator($1, $2)', [
          FORM_ID,
          COLLAB2.email,
        ]),
      );
      assert(
        rmOther?.code === '42501',
        `collaborator removing another must fail 42501, got ${rmOther?.code}`,
      );
      await asRole('authenticated', OWNER, 'select public.remove_form_collaborator($1, $2)', [
        FORM_ID,
        COLLAB2.email,
      ]);
    },
  );

  await check('7. Shared form does not count toward collaborator form quota', async () => {
    const quota = await asRole(
      'authenticated',
      COLLAB,
      'select used from public.form_quota_status()',
    );
    assert(
      Number(quota.rows[0]?.used) === 0,
      `expected 0 owned forms for collaborator, got ${quota.rows[0]?.used}`,
    );
  });

  await check(
    '8. Owner trashing the form revokes collaborator access; restoring brings it back',
    async () => {
      await asRole(
        'authenticated',
        OWNER,
        'update public.forms set deleted_at = now() where id = $1',
        [FORM_ID],
      );
      const whileTrashed = await asRole(
        'authenticated',
        COLLAB,
        'select id from public.forms where id = $1',
        [FORM_ID],
      );
      const subsWhileTrashed = await asRole(
        'authenticated',
        COLLAB,
        'select id from public.submissions where form_id = $1',
        [FORM_ID],
      );
      assert(whileTrashed.rowCount === 0, 'collaborator must lose access when owner trashes form');
      assert(
        subsWhileTrashed.rowCount === 0,
        'collaborator must lose submission access when owner trashes form',
      );

      await asRole(
        'authenticated',
        OWNER,
        'update public.forms set deleted_at = null where id = $1',
        [FORM_ID],
      );
      const afterRestore = await asRole(
        'authenticated',
        COLLAB,
        'select id from public.forms where id = $1',
        [FORM_ID],
      );
      assert(
        afterRestore.rowCount === 1,
        'collaborator should regain access after owner restores form',
      );
    },
  );

  await check('9. Collaborator can leave shared form and immediately loses access', async () => {
    const left = await asRole(
      'authenticated',
      COLLAB,
      'select public.remove_form_collaborator($1, $2) as removed',
      [FORM_ID, COLLAB.email],
    );
    assert(left.rows[0]?.removed === true, 'collaborator self-removal should return true');

    const afterLeave = await asRole(
      'authenticated',
      COLLAB,
      'select id from public.forms where id = $1',
      [FORM_ID],
    );
    assert(afterLeave.rowCount === 0, 'collaborator should see 0 forms after leaving');
  });

  await check('10. Rollback block reverts cleanly and 025 re-applies cleanly', async () => {
    await db.query(rollbackSql());
    await db.query(migrationSql);
  });

  await cleanup();
  await db.end();

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
