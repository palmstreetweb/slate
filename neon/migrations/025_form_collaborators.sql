-- Live form collaborators (ADR-077).
-- Lets a form owner share a live form with another Slate user by email so both
-- accounts can edit the form and view/manage its responses.
--
-- Apply after 024, then refresh the Data API schema cache:
--   neonctl data-api refresh-schema
--
-- Security model:
--   - `form_collaborators` has RLS forced and zero direct Data API grants.
--   - All reads/writes go through SECURITY DEFINER RPCs (`list_form_collaborators`,
--     `add_form_collaborator`, `remove_form_collaborator`), granted to `authenticated` only.
--   - `add_form_collaborator` is owner-only, rejects self-invite, caps at 20 per form,
--     and never reveals whether the invited email has an existing Slate account.
--   - Collaborators can SELECT/UPDATE active (non-trashed) shared forms and access their
--     submissions and form_files.
--   - Owner-only: INSERT/DELETE on `forms`, trashing/restoring (`deleted_at` frozen for
--     collaborators in `forms_enforce_owner`), fill password, response email notifications,
--     and adding/removing other collaborators.

-- ---------------------------------------------------------------------------
-- 1. Collaborators table
-- ---------------------------------------------------------------------------
create table if not exists public.form_collaborators (
  form_id text not null references public.forms (id) on delete cascade,
  email text not null,
  invited_by text not null,
  created_at timestamptz not null default now(),
  primary key (form_id, email),
  constraint form_collaborators_email_norm check (
    email = lower(btrim(email))
    and char_length(email) between 3 and 254
    and position('@' in email) > 1
    and position(' ' in email) = 0
  )
);

create index if not exists form_collaborators_email_idx
  on public.form_collaborators (email);

alter table public.form_collaborators enable row level security;
alter table public.form_collaborators force row level security;

revoke all on public.form_collaborators from public, authenticated, anonymous;

-- ---------------------------------------------------------------------------
-- 2. RLS helper functions (SECURITY DEFINER avoids policy recursion)
-- ---------------------------------------------------------------------------
create or replace function public.is_form_collaborator(p_form_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.form_collaborators c
    where c.form_id = p_form_id
      and c.email = public.auth_email()
  );
$$;

create or replace function public.can_access_form(p_form_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.forms f
    where f.id = p_form_id
      and (
        f.owner_id = public.auth_uid()
        or (
          f.deleted_at is null
          and exists (
            select 1
            from public.form_collaborators c
            where c.form_id = f.id
              and c.email = public.auth_email()
          )
        )
      )
  );
$$;

revoke all on function public.is_form_collaborator(text) from public, anonymous;
revoke all on function public.can_access_form(text) from public, anonymous;
grant execute on function public.is_form_collaborator(text) to authenticated;
grant execute on function public.can_access_form(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Update `forms_enforce_owner()` so collaborators cannot alter `deleted_at`
-- ---------------------------------------------------------------------------
create or replace function public.forms_enforce_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  uid text;
  v_used integer;
  v_limit integer;
begin
  uid := public.auth_uid();

  if tg_op = 'INSERT' then
    if uid is null then
      raise exception 'not authenticated' using errcode = '42501';
    end if;
    -- Always bind to the signed-in user (ignore client-supplied owner_id).
    new.owner_id := uid;

    -- ON CONFLICT UPDATE still fires BEFORE INSERT. Don't block edits.
    if exists (select 1 from public.forms f where f.id = new.id) then
      return new;
    end if;

    -- Serialize two tabs / two API calls creating at the same time.
    perform pg_advisory_xact_lock(87123001, hashtext(uid));

    select count(*)::integer into v_used
    from public.forms
    where owner_id = uid;

    v_limit := public.form_quota_limit();
    if v_used >= v_limit then
      raise exception 'FORM_QUOTA_EXCEEDED'
        using errcode = 'P0001',
              detail = format('used=%s limit=%s', v_used, v_limit),
              hint = 'Permanently delete forms from Trash to make room.';
    end if;

    return new;
  end if;

  -- UPDATE: never transfer ownership via the Data API.
  new.owner_id := old.owner_id;
  -- Collaborators may edit an active form, never trash or restore it.
  if old.owner_id is distinct from uid then
    new.deleted_at := old.deleted_at;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Update RLS policies on `forms`, `submissions`, `form_files`
-- ---------------------------------------------------------------------------

-- forms: split ALL into per-operation policies so INSERT/DELETE remain owner-only.
drop policy if exists forms_owner_all on public.forms;
drop policy if exists forms_select_access on public.forms;
drop policy if exists forms_insert_owner on public.forms;
drop policy if exists forms_update_access on public.forms;
drop policy if exists forms_delete_owner on public.forms;

create policy forms_select_access on public.forms
  for select
  to authenticated
  using (
    owner_id = (select public.auth_uid())
    or (deleted_at is null and public.is_form_collaborator(id))
  );

create policy forms_insert_owner on public.forms
  for insert
  to authenticated
  with check (owner_id = (select public.auth_uid()));

create policy forms_update_access on public.forms
  for update
  to authenticated
  using (
    owner_id = (select public.auth_uid())
    or (deleted_at is null and public.is_form_collaborator(id))
  )
  with check (
    owner_id = (select public.auth_uid())
    or (deleted_at is null and public.is_form_collaborator(id))
  );

create policy forms_delete_owner on public.forms
  for delete
  to authenticated
  using (owner_id = (select public.auth_uid()));

-- submissions: owner or collaborator on an active form.
drop policy if exists submissions_owner_all on public.submissions;
create policy submissions_owner_all on public.submissions
  for all
  to authenticated
  using (public.can_access_form(form_id))
  with check (public.can_access_form(form_id));

-- form_files: owner or collaborator on an active form.
drop policy if exists form_files_owner_all on public.form_files;
create policy form_files_owner_all on public.form_files
  for all
  to authenticated
  using (public.can_access_form(form_id))
  with check (public.can_access_form(form_id));

-- ---------------------------------------------------------------------------
-- 5. Collaborator management RPCs
-- ---------------------------------------------------------------------------
create or replace function public.list_form_collaborators(p_form_id text)
returns table (
  email text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid text;
begin
  uid := public.auth_uid();
  if uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  if p_form_id is null or not public.can_access_form(p_form_id) then
    return;
  end if;

  return query
  select c.email, c.created_at
  from public.form_collaborators c
  where c.form_id = p_form_id
  order by c.created_at asc, c.email asc;
end;
$$;

create or replace function public.add_form_collaborator(p_form_id text, p_email text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  uid text;
  v_self text;
  v_email text;
  v_count integer;
begin
  uid := public.auth_uid();
  if uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  v_email := lower(btrim(coalesce(p_email, '')));
  if char_length(v_email) < 3
     or char_length(v_email) > 254
     or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'COLLABORATOR_INVALID_EMAIL'
      using errcode = 'P0001',
            hint = 'Enter a valid email address.';
  end if;

  v_self := public.auth_email();
  if v_self is not null and v_email = v_self then
    raise exception 'COLLABORATOR_SELF'
      using errcode = 'P0001',
            hint = 'You already own this form.';
  end if;

  -- Owner-only on an active (non-trashed) form. Same error for "not yours" and "not found".
  if not exists (
    select 1
    from public.forms f
    where f.id = p_form_id
      and f.owner_id = uid
      and f.deleted_at is null
  ) then
    raise exception 'form not found' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(87123025, hashtext(p_form_id));

  if exists (
    select 1
    from public.form_collaborators c
    where c.form_id = p_form_id
      and c.email = v_email
  ) then
    return v_email;
  end if;

  select count(*)::integer into v_count
  from public.form_collaborators c
  where c.form_id = p_form_id;

  if v_count >= 20 then
    raise exception 'COLLABORATOR_LIMIT'
      using errcode = 'P0001',
            hint = 'Remove someone before adding more collaborators (max 20 per form).';
  end if;

  insert into public.form_collaborators (form_id, email, invited_by)
  values (p_form_id, v_email, uid)
  on conflict (form_id, email) do nothing;

  return v_email;
end;
$$;

create or replace function public.remove_form_collaborator(p_form_id text, p_email text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  uid text;
  v_self text;
  v_email text;
  v_is_owner boolean;
begin
  uid := public.auth_uid();
  if uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' then
    return false;
  end if;

  v_self := public.auth_email();
  select exists (
    select 1
    from public.forms f
    where f.id = p_form_id
      and f.owner_id = uid
  ) into v_is_owner;

  -- Owner can remove anyone; a collaborator can remove themselves ("Leave").
  if not v_is_owner and (v_self is null or v_email <> v_self) then
    raise exception 'form not found' using errcode = '42501';
  end if;

  delete from public.form_collaborators c
  where c.form_id = p_form_id
    and c.email = v_email;

  return found;
end;
$$;

revoke all on function public.list_form_collaborators(text) from public, anonymous;
revoke all on function public.add_form_collaborator(text, text) from public, anonymous;
revoke all on function public.remove_form_collaborator(text, text) from public, anonymous;

grant execute on function public.list_form_collaborators(text) to authenticated;
grant execute on function public.add_form_collaborator(text, text) to authenticated;
grant execute on function public.remove_form_collaborator(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Rollback (run manually if reverting 025)
-- ---------------------------------------------------------------------------
-- drop function if exists public.remove_form_collaborator(text, text);
-- drop function if exists public.add_form_collaborator(text, text);
-- drop function if exists public.list_form_collaborators(text);
--
-- drop policy if exists forms_select_access on public.forms;
-- drop policy if exists forms_insert_owner on public.forms;
-- drop policy if exists forms_update_access on public.forms;
-- drop policy if exists forms_delete_owner on public.forms;
-- create policy forms_owner_all on public.forms
--   for all to authenticated
--   using (owner_id = (select public.auth_uid()))
--   with check (owner_id = (select public.auth_uid()));
--
-- drop policy if exists submissions_owner_all on public.submissions;
-- create policy submissions_owner_all on public.submissions
--   for all to authenticated
--   using (exists (select 1 from public.forms f where f.id = form_id and f.owner_id = (select public.auth_uid())))
--   with check (exists (select 1 from public.forms f where f.id = form_id and f.owner_id = (select public.auth_uid())));
--
-- drop policy if exists form_files_owner_all on public.form_files;
-- create policy form_files_owner_all on public.form_files
--   for all to authenticated
--   using (exists (select 1 from public.forms f where f.id = form_id and f.owner_id = (select public.auth_uid())))
--   with check (exists (select 1 from public.forms f where f.id = form_id and f.owner_id = (select public.auth_uid())));
--
-- drop function if exists public.can_access_form(text);
-- drop function if exists public.is_form_collaborator(text);
-- drop table if exists public.form_collaborators;
