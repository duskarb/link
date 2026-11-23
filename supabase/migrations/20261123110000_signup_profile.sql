-- Sign-up asks for a name, a handle and consent; the account arrives with its profile.
begin;

-- Lets the sign-up form say a handle is taken before an account is created.
create function public.handle_available(p_handle text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.profiles where handle = lower(trim(p_handle)));
$$;
revoke all on function public.handle_available(text) from public;
grant execute on function public.handle_available(text) to anon, authenticated;

-- Consent records stay out of the public API.
create table link_private.member_consents (
  user_id uuid primary key references auth.users on delete cascade,
  terms_accepted_at timestamptz,
  newsletter boolean not null default false,
  updated_at timestamptz not null default now()
);
revoke all on link_private.member_consents from public, anon, authenticated;

create function link_private.create_signup_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  handle text := lower(trim(meta->>'handle'));
  full_name text := nullif(left(trim(concat_ws(' ', trim(meta->>'first_name'), trim(meta->>'last_name'))), 60), '');
begin
  insert into link_private.member_consents(user_id, terms_accepted_at, newsletter)
  values (new.id,
          case when meta->>'terms_accepted' = 'true' then now() end,
          coalesce(meta->>'newsletter' = 'true', false))
  on conflict (user_id) do nothing;
  -- A taken or malformed handle never blocks the account; the member picks one after logging in.
  if handle ~ '^[a-z0-9][a-z0-9_]{1,22}[a-z0-9]$' then
    begin
      insert into public.profiles(user_id, handle, name) values (new.id, handle, full_name)
      on conflict do nothing;
    exception when others then null;
    end;
  end if;
  return new;
end;
$$;
revoke all on function link_private.create_signup_profile() from public, anon, authenticated;
create trigger link_signup_profile after insert on auth.users
  for each row execute function link_private.create_signup_profile();

commit;
