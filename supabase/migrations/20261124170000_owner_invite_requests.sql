-- The owner reads and clears invite requests in Settings instead of the SQL editor.
-- The owner is whoever holds the owner link (or @duskarb before that link is given out).
-- Everyone else gets null back, and the table itself stays closed to reading.
begin;

-- Already made by 20261123170000_invite_codes.sql; repeated here so this file also works alone.
create table if not exists public.invite_requests (
  id bigint generated always as identity primary key,
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254),
  note text check (length(note) <= 500),
  created_at timestamptz not null default now()
);
alter table public.invite_requests enable row level security;
revoke all on public.invite_requests from public, anon, authenticated;
grant insert (email, note) on public.invite_requests to anon, authenticated;
drop policy if exists invite_request_insert on public.invite_requests;
create policy invite_request_insert on public.invite_requests for insert to anon, authenticated with check (true);

create or replace function link_private.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    exists (select 1 from link_private.invite_codes
            where note = 'owner link' and owner_id = auth.uid())
    or exists (select 1 from public.profiles
               where handle = 'duskarb' and user_id = auth.uid()));
$$;
revoke all on function link_private.is_owner() from public, anon, authenticated;

-- Requests, newest first, with the owner link to send them.
create or replace function public.owner_invite_requests() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when link_private.is_owner() then jsonb_build_object(
    'code', (select code from link_private.invite_codes where note = 'owner link'
             order by created_at limit 1),
    'requests', coalesce((select jsonb_agg(jsonb_build_object(
                  'id', id, 'email', email, 'created_at', created_at) order by created_at desc)
                from public.invite_requests), '[]'::jsonb))
  end;
$$;
revoke all on function public.owner_invite_requests() from public, anon;
grant execute on function public.owner_invite_requests() to authenticated;

-- Once an invitation is sent the address is deleted, as the privacy page promises.
create or replace function public.owner_clear_invite_request(p_id bigint) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not link_private.is_owner() then return false; end if;
  delete from public.invite_requests where id = p_id;
  return found;
end;
$$;
revoke all on function public.owner_clear_invite_request(bigint) from public, anon;
grant execute on function public.owner_clear_invite_request(bigint) to authenticated;

commit;
