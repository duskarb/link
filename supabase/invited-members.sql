-- A Supabase Auth admin email invitation grants membership.
begin;
create schema if not exists link_private;
revoke all on schema link_private from public, anon, authenticated;
create function link_private.accept_invited_member() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.members(user_id) values(new.id) on conflict do nothing;
  return new;
end;
$$;
revoke all on function link_private.accept_invited_member() from public, anon, authenticated;
create trigger link_invited_member after insert or update of invited_at on auth.users
for each row when (new.invited_at is not null) execute function link_private.accept_invited_member();
insert into public.members(user_id) select id from auth.users where invited_at is not null on conflict do nothing;
commit;
