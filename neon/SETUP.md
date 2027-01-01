# Neon Console setup (ADR-029)

Do this once on the **Palm Street Web** Neon project (AWS US East 2 / Ohio).

## 1. Data API + Managed Better Auth

1. Neon Console → **Postgres database → Data API**
2. Check **Use Managed Better Auth**
3. Check **Grant public schema access**
4. Click **Enable Data API**
5. Copy the HTTPS database URL for the SPA:

```text
https://ep-….aws.neon.tech/neondb
```

(That is `VITE_NEON_URL` — host + database name over HTTPS, **not** the `postgresql://` connection string.)

Public fill links (`/forms/{slug}`) load the form from the `submitresponse` Function
(`GET ?op=form&slug=`, ADR-061), which throttles unknown-slug lookups per IP. They need no login
and no Data API access. `get_form_by_slug` stays callable anonymously only until 018 (below).

## 2. Google OAuth

1. Neon Console → **Auth → Configuration**
2. Enable **Google**
3. Google Cloud OAuth client (Web):
   - Authorized redirect URI: `{NEON_AUTH_BASE_URL}/callback/google`
   - Origins: `http://localhost:5173`, `https://slateforms.vercel.app`
4. Trusted domains in Neon Auth: same origins

## 3. Object Storage

1. Neon Console → **Object storage** (or declare in `neon.ts` + `neon deploy`)
2. Create private bucket **`form-uploads`**
3. Ensure branch region is `aws-us-east-2` or `aws-eu-central-1` (Object Storage beta regions)

## 4. Apply SQL

In the Neon SQL Editor (or `psql` with the **direct** connection string — not the `-pooler` one: the Functions SET an 8 s statement timeout on their pooled sessions, and a transaction pooler may hand such a session to a migration), run in order:

1. `neon/migrations/001_initial.sql`
2. `neon/migrations/002_team_allowlist.sql`
3. `neon/migrations/003_submit_rate_limit.sql`
4. `neon/migrations/004_auth_email_claims.sql`
5. `neon/migrations/005_fix_team_rls.sql`
6. `neon/migrations/006_auth_email_harden.sql`
7. `neon/migrations/007_team_allowlist_rpc.sql`
8. `neon/migrations/008_open_signup_owner_rls.sql`
9. `neon/migrations/009_auth_email_pending.sql`
10. `neon/migrations/010_form_quota.sql`
11. `neon/migrations/011_feedback.sql`
12. `neon/migrations/012_fill_password.sql`
13. `neon/migrations/013_hardening.sql`
14. `neon/migrations/014_ai_quota.sql`
15. `neon/migrations/015_slug_lock.sql`
16. `neon/migrations/016_crowd_rate_limits.sql`
17. `neon/migrations/017_slug_oracle.sql`
18. `neon/migrations/018_revoke_get_form_by_slug.sql`: **not with the others.** Apply it 24 h after the SPA that loads forms through the Function is live (ADR-061).
19. `neon/migrations/019_form_close.sql` (ADR-063)
20. `neon/migrations/020_signup_slots.sql` (ADR-066)
21. `neon/migrations/021_storage_quotas.sql` (ADR-067): see below — it comes with a backfill and a deploy order.
22. `neon/migrations/022_slug_server_assigned.sql` (ADR-071): the server assigns every new form's slug; size CHECKs on forms and feedback. See below.
23. `neon/migrations/023_response_email.sql` (ADR-072): owners can turn on new-response emails per form. Comes with the `notifysend` Function. Its 5-minute schedule is declared in `neon.ts` and left **disabled** so Neon Postgres can suspend. See below.
24. `neon/migrations/024_owner_settings.sql` (ADR-074): studio settings (color mode, UI theme, size, sounds) follow the account. No Function; apply before or after the site, then refresh the schema cache.
25. `neon/migrations/025_form_collaborators.sql` (ADR-077): share a live form with another Slate user. Refresh the schema cache after.
26. `neon/migrations/026_form_link_clicks.sql` (ADR-080): outbound phrase-link clicks. Apply after 025, refresh the schema cache, then redeploy `submitresponse`.

Then **Data API → Refresh schema cache**. Do this after every migration that adds a column or
changes a function signature — 012 does both (`forms.fill_locked`, `get_form_by_slug` gains
`locked`, new `set_form_fill_password`). Until the cache is refreshed the Share password row
errors and locked forms can't be set.

After 012, redeploy `submitresponse` and `storagesign` (section 5). They hold the unlock op and
the unlock-token checks on submit and public uploads (ADR-043). Order that is always safe:
SQL → refresh cache → redeploy both Functions → ship the SPA.

Apply 014 (and refresh the cache) before deploying the `/api/generate` that calls it. Build with AI
fails closed with a 503 until `consume_ai_generation` exists (ADR-051). Caps: 25 per user and 500
overall per UTC day — edit `ai_quota_limits()` to change them.

014 also generates a server key. After pasting it, run `select key from public.ai_quota_key;` and set the value as `AI_QUOTA_KEY` on the Vercel project (Production), then redeploy. Build with AI stays at 503 until both exist (ADR-051).

015 locks form links (ADR-057): a slug never changes, trashed forms keep theirs, and a permanently deleted form retires its slug for good. No cache refresh or Function redeploy.

016 (ADR-058) replaces the rate core: `consume_submit_rates` (all or nothing, denials write nothing), `try_fill_password`, and a 6-character fill password minimum. Apply it BEFORE redeploying `submitresponse` and `storagesign`; the new Functions answer 503 on submit and upload, and every password reads as wrong, until it exists. `consume_submit_rate` keeps its signature, so today's Functions and `authemail` keep working on it. No cache refresh.

017 (ADR-061) closes the slug oracle: `lookup_public_form` (distinct unknown slugs per IP, over budget refuses hits too), `slug_miss_buckets`, and `forms.published_name` (the title as of the last publish, kept by a trigger). `get_form_by_slug` keeps its signature and grants but returns the published title. Apply it BEFORE redeploying `submitresponse`; the new Function answers 503 on form loads and unlocks until it exists. Then refresh the Data API schema cache (`npx neonctl data-api refresh-schema --project-id … --branch production --database neondb`): the studio reads `published_name` to offer Republish after a rename (ADR-061 (h)); on a stale cache it still works without that. Order: 017 → refresh cache → redeploy `submitresponse` → ship the SPA → 24 h later, 018. The file ends with its own rollback SQL.

018 revokes anonymous and signed-in EXECUTE on `get_form_by_slug`. After it, a rollback of the SPA to a pre-ADR-061 build breaks public forms until you run the GRANT at the bottom of 018.

021 (ADR-067) adds storage quotas: every object storagesign signs gets a row in `form_uploads` (the server picks its key), each account may keep **2 GiB** of files (claimed, plus unclaimed uploads for 2 h after signing; `storage_quota_limit()`), one network may hold at most half of that (1 GiB) unclaimed (32 MiB for requests without a client IP), a response claims its files in the same transaction as its insert, files of responses and forms deleted for good are deleted from the bucket, and uploads nobody claimed are deleted after 24 h. Numbers live in `storage_quota_limit()`, `storage_pending_limit()`, `storage_global_limit()`, `storage_pending_ttl()`, `storage_pending_count_window()`, `storage_net_share_limit()` and `storage_net_share_noip_limit()` — `create or replace` one to change it. To give one account more room for a big event (and back):

```sql
insert into public.storage_quota_overrides (owner_id, bytes, note)
values ('<owner id>', 5::bigint * 1024 * 1024 * 1024, 'Spring fair 2026')   -- 5 GiB
on conflict (owner_id) do update set bytes = excluded.bytes, note = excluded.note, updated_at = now();
-- the id: select id, email from neon_auth."user" where email = '…';
delete from public.storage_quota_overrides where owner_id = '<owner id>';
```

Deploy in one sitting:

1. Apply 021, then `npx neonctl@latest data-api refresh-schema …` (the studio's storage meter calls `storage_quota_status`). Today's Functions keep working on it.
2. Redeploy `storagesign`. From now on every upload is recorded; storagesign answers 503 on uploads if 021 is missing.
3. Wait 10 minutes (the old storagesign's last presigned uploads expire), then register the objects already in the bucket — first a dry run, which prints counts and bytes and writes nothing:
   ```bash
   DATABASE_URL=<production neondb_owner> CONFIRM_HOST=<that host> \
   NEON_PROJECT_ID=<id> NEON_BRANCH=production \
   npx vite-node scripts/backfill-storage-uploads.ts            # then again with --apply
   ```
   Objects no response names are registered as unclaimed (`--orphans=register`, the default and the call made on 2026-10-03), so they are deleted 24 h after `--apply` unless someone submits them; `--orphans=skip` leaves them unregistered (never counted, never deleted). The bucket is only listed, never written.
4. Redeploy `submitresponse`, then ship the SPA.

Pages loaded before the deploy keep uploading for **72 h after 021 is applied** (`storage_legacy_until()`); the SPA must be live well before then. Rollback: the SPA (optional), `submitresponse`, `storagesign`, then 021's rollback block, then refresh the schema cache. There is no new Function env. `scripts/check-storage-quotas.ts` runs the whole thing against a throwaway branch it creates and deletes.

022 (ADR-071, security audit 2026-10) makes the database assign every new form's slug (a client's value is kept only when it is that account's own retired slug), caps `forms.name` at 200 characters and `schema` / `published_schema` at 1 MB of JSON text, bounds `feedback` rows and takes back its unused update/delete grants, and revokes Data API execute on pgcrypto's functions where `neondb_owner` owns them (on this project they are `cloud_admin`'s, so that block only prints a NOTICE listing them; see ADR-071). Deploy in one sitting:

1. Apply 022 (direct connection string), then `npx neonctl@latest data-api refresh-schema --project-id <id> --branch production --database neondb` (nothing changes shape; this keeps the cache in step). Today's site keeps working: its insert already takes the slug the database returns.
2. Redeploy all three Functions (`submitresponse`, `storagesign`, `authemail`, section 5): an 8 s statement / 4 s lock ceiling SET on every connection plus a 10 s client timeout, the server-computed quiz score, the `Infinity` guard, the `STORAGE_SIGN_MAX_BYTES` integer check, and the pending sign-in row deleted once its mail is sent. No new env.
3. Ship the site: `/api` helpers moved under `api/_lib/` (the nine stray Functions disappear), the 25 s PDF deadline, `/api/auth-email` refusing unsigned or oversized posts itself, `Cache-Control: no-store` on `/api/generate`, CSP `connect-src` pinned to this project's exact Neon hosts (both Functions, auth, Data API, and the branch's Object Storage endpoint `https://<branch-id>.storage.c-4.us-east-2.aws.neon.tech`; check it against `AWS_ENDPOINT_URL_S3` on `storagesign` if a presigned PUT ever fails), `/forms/{slug}/` embeddable, fonts self-hosted, Sentry on fill pages errors-only.

Rollback: the site, then the Functions (previous builds), then 022's rollback block (at the end of the file), then refresh the schema cache. `scripts/check-slug-assign.ts` runs 022 and its rollback against a throwaway branch it creates and deletes.

023 (ADR-072) lets an owner get an email when responses arrive: Share → **Email me new responses**, per form, off by default, sent only to the account's verified sign-in address, at most one email per form every 15 minutes, with a count and a link (never an answer). Nothing on the submit path changes; `submitresponse` is not redeployed.

The sender is a Neon Function Trigger named `response-emails` (`*/5 * * * *` UTC, `POST /run` on `notifysend`). That poll queries Postgres every 5 minutes even when no email is due, which keeps the compute from suspending. `neon.ts` declares the trigger with `enabled: false`. Merging that file does **not** change the live Neon project: production Functions are deployed with the CLI, and Vercel only ships the SPA. After this change, disable the live trigger (below) or the 5-minute wake continues.

1. Apply 023 (direct connection string), then `npx neonctl@latest data-api refresh-schema --project-id <id> --branch production --database neondb`. Until the cache is refreshed the switch stays hidden.
2. Deploy `notifysend` (section 5) with `RESEND_API_KEY` (the same key as `authemail`), `UNSUB_SECRET` (`openssl rand -base64 48`; at least 32 characters, never shown to anyone) and `NOTIFY_PUBLIC_URL` (the Function's own https URL, printed by the deploy; the unsubscribe links point at it). Optional: `STUDIO_URL` (default `https://slateforms.vercel.app`), `NOTIFY_EMAIL_FROM`. A run with any of the three missing sends nothing and logs which.
3. Leave the schedule **off**. If a trigger named `response-emails` already exists and is enabled:
   ```bash
   npx neonctl@latest triggers list --project-id <id> --branch production
   npx neonctl@latest triggers disable <trigger-id> --project-id <id> --branch production
   ```
   Confirm `Enabled` is `false` and `Next Run At` is empty. `npx neonctl@latest deploy` applies the same `enabled: false` from `neon.ts` when the project is linked. Do not omit `enabled`: the config package defaults a declared trigger to on.
4. Ship the site (the Share switch). While the schedule is off, turning the switch on stores the preference and sends no email.

To turn response emails back on later: set `enabled: true` on the `response-emails` trigger in `neon.ts`, then either `npx neonctl@latest triggers enable <trigger-id> --project-id <id> --branch production` or `npx neonctl@latest deploy`. Confirm one `[notifysend] run` line in `npx neonctl@latest logs query --source function`.

Caps live in 023 as functions (`response_email_window`, `response_email_owner_day_max` 50, `response_email_day_max` 300 for everyone: response emails share one Resend account with sign-in mail and must never use up its quota). Rollback of mail: `npx neonctl@latest triggers disable <id>` stops every email at once; then the site, then 023's rollback block, then refresh the schema cache. `scripts/check-response-email.ts` runs 023, the real Function and the rollback against a throwaway branch it creates and deletes.

Anyone can sign up (Google, magic link, or email code). Each account owns its own forms (ADR-036).
Each account is capped at **50 forms** including Trash (ADR-038); permanent delete frees a slot.
Public fill links (`#/f/{slug}`) still work without login.

Enable **Auth → Plugins → Magic Link** so email sign-in can send a clickable link as well as a 6-digit code. Trusted origins must include `https://slateforms.vercel.app`, `http://127.0.0.1:5173`, and `http://localhost:5173` (localhost allowed). Google and magic-link callbacks return to whichever of those origins the user started on.

Branded mail (ADR-037): after deploying `authemail`, point **Auth → Configuration → Webhooks** at `https://slateforms.vercel.app/api/auth-email` (not the Neon Function URL — Neon rejects its own infrastructure) and subscribe to `send.otp` + `send.magic_link` (timeout 8s). That replaces Neon’s two default emails with one Slate-lockup message (link + code) via Resend.

## 5. Deploy Functions

```bash
npx neonctl@latest auth   # once
npx neonctl@latest functions deploy submitresponse --src neon/functions/submit-response --project-id <id>
npx neonctl@latest functions deploy storagesign --src neon/functions/storage-sign --project-id <id> --env NEON_AUTH_URL=https://<ep>.neonauth.<region>.aws.neon.tech/neondb/auth
npx neonctl@latest functions deploy authemail --src neon/functions/auth-email --project-id <id>
npx neonctl@latest functions deploy invitesend --src neon/functions/invite-send --project-id <id> --env RESEND_API_KEY=… --env NEON_AUTH_URL=https://<ep>.neonauth.<region>.aws.neon.tech/neondb/auth
npx neonctl@latest functions deploy notifysend --src neon/functions/notify-send --project-id <id> --env RESEND_API_KEY=… --env UNSUB_SECRET=… --env NOTIFY_PUBLIC_URL=https://…
```

Or use `neon.ts` + `npx neonctl@latest deploy` when the project is linked.

Set function env (repeatable `--env KEY=VALUE`):

- `RESEND_API_KEY` — **required** on `authemail`, `invitesend`, and `notifysend`. `submitresponse` sends no email; owners who turn emails on get them from the `notifysend` schedule (ADR-072) only while that trigger is enabled.
- `invitesend`: `NEON_AUTH_URL` (required, ADR-079), optional `STUDIO_URL`, `INVITE_EMAIL_FROM`, `INVITE_REPLY_TO`
- `notifysend`: `UNSUB_SECRET` and `NOTIFY_PUBLIC_URL` (required, ADR-072), `STUDIO_URL` and `NOTIFY_EMAIL_FROM` (optional)
- Optional Reply-To on every sender: `AUTH_EMAIL_REPLY_TO`, `NOTIFY_EMAIL_REPLY_TO`, `INVITE_REPLY_TO` (default `Palm Street Web <hello@palmstreetweb.com>`)
- `authemail` and `storagesign`: `NEON_AUTH_URL` (Auth base, for JWKS — storagesign verifies owner JWTs with it, ADR-046)
- Optional rate limits (ADR-058). Integers only; anything else keeps the default, and each Function logs its effective limits on start. Windows are fixed.
  - `submitresponse`: `SUBMIT_RATE_IP_OWNER_MAX` (2000 units of 4 KiB per hour, IP + form owner), `SUBMIT_RATE_IP_MAX` (10000 units per hour, IP), `UNLOCK_RATE_PW_MAX` (2000 password attempts per 10 min, IP + owner), `UNLOCK_RATE_PW_IP_MAX` (10000 per 10 min, IP), `UNLOCK_RATE_FAIL_IP_MAX` (500 misses per hour, IP), `UNLOCK_RATE_FAIL_FORM_MAX` (300 misses per hour, form), `FORM_LOOKUP_MISS_MAX` (300 distinct unknown slugs per 10 min, IP; form loads and unlocks, ADR-061), `CLICK_RATE_IP_OWNER_MAX` (8000 clicks per hour, IP + form owner, ADR-080), `CLICK_RATE_IP_MAX` (20000 clicks per hour, IP)
  - `storagesign`: `STORAGE_SIGN_MAX_BYTES` (32 MiB per file), `STORAGE_SIGN_IP_OWNER_MAX` (8192 units of 256 KiB per hour, public uploads, IP + owner), `STORAGE_SIGN_IP_MAX` (40960 units per hour, IP), `STORAGE_SIGN_DRAFT_USER_MAX` (8192 units per hour, draft uploads, account), `STORAGE_SIGN_READ_USER_MAX` (3000 reads per 10 min, account), `STORAGE_SIGN_READ_IP_MAX` (15000 reads per 10 min, IP), `STORAGE_SIGN_CONTENT_MAX_BYTES` (10485760, largest in-app preview)
  - Retired, no longer read: `SUBMIT_RATE_IP_FORM_MAX`, `SUBMIT_RATE_IP_FORM_WINDOW_SEC`, `SUBMIT_RATE_IP_WINDOW_SEC`, `UNLOCK_RATE_IP_SLUG_*`, `UNLOCK_RATE_IP_MAX`, `UNLOCK_RATE_IP_WINDOW_SEC`, `STORAGE_SIGN_IP_FORM_*`, `STORAGE_SIGN_IP_WINDOW_SEC`, `STORAGE_SIGN_READ_IP_WINDOW_SEC`. Remove any that are set with `--env NAME=`.
- Object Storage credentials are injected by Neon when Storage is enabled on the branch

Copy the function HTTPS URLs into Vercel / `.env.local`:

```text
VITE_SUBMIT_URL=https://….neon.tech/…/submitresponse
VITE_STORAGE_SIGN_URL=https://….neon.tech/…/storagesign
```

## 6. Local + Vercel env

```text
VITE_NEON_URL=https://ep-….aws.neon.tech/neondb
VITE_SUBMIT_URL=…
VITE_STORAGE_SIGN_URL=…
VITE_INVITE_URL=https://….invitesend….neon.tech
VITE_PUBLIC_FORM_BASE=https://slateforms.vercel.app
# VITE_ADMIN_OFFLINE=1   # local UI without Neon
```

Remove any `VITE_SUPABASE_*` keys from Vercel.

## 7. Own Google OAuth (before wider launch)

Neon’s shared Google keys are fine for demos. For branded production:

1. Google Cloud Console → create an OAuth **Web** client
2. Authorized JavaScript origins: `https://slateforms.vercel.app`, `http://localhost:5173`
3. Authorized redirect URI: `{NEON_AUTH_BASE_URL}/callback/google` (from Neon Auth → Configuration)
4. Neon Console → **Auth → Configuration → Google** → paste **your** Client ID + Secret (turn off shared keys)
5. Confirm trusted domains include `https://slateforms.vercel.app`

## 8. Keep Slate mail out of Spam (ADR-079)

SPF, DKIM, and DMARC already pass for `notifications@palmstreetweb.com`. Inbox placement still depends on the steps below. Code changes in this repo are not enough while links point at `*.vercel.app`.

1. Attach a custom domain on the Vercel `slate` project that sits under `palmstreetweb.com` (for example `slate.palmstreetweb.com`). Keep `slateforms.vercel.app` working so printed links do not break.
2. Set Vercel `VITE_PUBLIC_FORM_BASE` to that custom origin.
3. Set `STUDIO_URL` on `invitesend` and `notifysend` to the same origin, then redeploy those Functions.
4. Add the custom origin to Neon Auth trusted domains, Google OAuth JavaScript origins, and the Auth webhook URL if it should move off `slateforms.vercel.app`.
5. Deploy `invitesend`, set Vercel `VITE_INVITE_URL` to its URL, redeploy `authemail` and `notifysend`, then ship the SPA.
6. In Resend, keep the domain verified. Optional: turn on open/click tracking only if you need it; tracking pixels can hurt transactional mail.
7. DNS: keep `send.palmstreetweb.com` SPF (`include:amazonses.com`) and `resend._domainkey`. Tighten DMARC from `p=quarantine; pct=25` to `p=quarantine; pct=100` (or `p=reject`) once reports look clean, and add a `rua=` mailbox. Apex SPF stays Google-only; Resend uses the `send.` subdomain.
8. After a test invite, open the message in Gmail → Show original. Confirm Inbox, `dmarc=pass`, Reply-To present, and links on the custom domain. If it still lands in Spam, mark it Not spam once so Gmail can learn this sender.

## 9. Rotate DB password (if it ever leaked)

If a Neon role password appeared in a terminal log or chat:

1. Neon Console → project → **Settings → Reset password** (or Roles)
2. Update any saved connection strings / `DATABASE_URL` used by Functions / local `psql`
3. SPA does **not** use the Postgres password — only `VITE_NEON_URL` (HTTPS Data API) — so no Vercel SPA env change unless you also stored the SQL URL somewhere
