-- Outbound hyperlink click tracking (ADR-080).
-- Respondents clicking a rendered phrase link on a live published form
-- (`https:`, `http:`, `mailto:`, `tel:`) write one row here. Owners and
-- collaborators read aggregated counts through `list_form_link_clicks`.
--
-- Apply after 025, then refresh the Data API schema cache:
--   neonctl data-api refresh-schema
-- Redeploy `submitresponse` after this file: the Function inserts clicks.
--
-- Security model:
--   - `form_link_clicks` has RLS forced and zero Data API grants.
--   - Anonymous inserts go through the submitresponse Function (table owner),
--     never through an anonymous RPC (ADR-061).
--   - `list_form_link_clicks` is SECURITY DEFINER, granted to `authenticated`
--     only, and returns rows only when `can_access_form` is true (owner or
--     collaborator). Anyone else gets an empty set (no form-id oracle).
--   - Existing forms and submissions are untouched.

-- ---------------------------------------------------------------------------
-- 1. Click events
-- ---------------------------------------------------------------------------
create table if not exists public.form_link_clicks (
  id uuid primary key default gen_random_uuid(),
  form_id text not null references public.forms (id) on delete cascade,
  url text not null,
  label text,
  created_at timestamptz not null default now(),
  constraint form_link_clicks_url_len check (char_length(url) between 1 and 2048),
  constraint form_link_clicks_label_len check (label is null or char_length(label) between 1 and 200),
  constraint form_link_clicks_scheme check (
    url ~* '^https://'
    or url ~* '^http://'
    or url ~* '^mailto:'
    or url ~* '^tel:'
  )
);

create index if not exists form_link_clicks_form_url_idx
  on public.form_link_clicks (form_id, url);

create index if not exists form_link_clicks_form_created_idx
  on public.form_link_clicks (form_id, created_at desc);

alter table public.form_link_clicks enable row level security;
alter table public.form_link_clicks force row level security;

revoke all on public.form_link_clicks from public, authenticated, anonymous;

-- ---------------------------------------------------------------------------
-- 2. Owner / collaborator aggregation
-- ---------------------------------------------------------------------------
create or replace function public.list_form_link_clicks(p_form_id text)
returns table (
  url text,
  label text,
  clicks bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_form_id is null or p_form_id = '' or not public.can_access_form(p_form_id) then
    return;
  end if;

  return query
  select
    c.url,
    (
      array_agg(c.label order by c.created_at desc)
        filter (where c.label is not null and c.label <> '')
    )[1] as label,
    count(*)::bigint as clicks
  from public.form_link_clicks c
  where c.form_id = p_form_id
  group by c.url
  order by count(*) desc, c.url;
end;
$$;

revoke all on function public.list_form_link_clicks(text) from public, anonymous;
grant execute on function public.list_form_link_clicks(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Rollback (run manually if reverting 026)
-- ---------------------------------------------------------------------------
-- drop function if exists public.list_form_link_clicks(text);
-- drop table if exists public.form_link_clicks;
