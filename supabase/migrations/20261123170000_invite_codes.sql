-- Sign-up is by invitation: a new account needs an invite code.
-- Sized for a small circle (about 50 people to start): plain codes in a private table, no
-- waitlist machinery. The owner hands out the first codes; a member who has shared three
-- works receives five codes of their own.
begin;

create table link_private.invite_codes (
  code text primary key check (code ~ '^[A-Z0-9-]{4,32}$'),
  note text,                          -- who it was meant for, for the owner's own memory
  owner_id uuid references auth.users on delete set null,  -- the member who can hand it out
  max_uses int not null default 1 check (max_uses > 0),
  used int not null default 0,
  created_at timestamptz not null default now()
);
revoke all on link_private.invite_codes from public, anon, authenticated;

create table link_private.invite_redemptions (
  user_id uuid primary key references auth.users on delete cascade,
  code text not null references link_private.invite_codes,
  redeemed_at timestamptz not null default now()
);
revoke all on link_private.invite_redemptions from public, anon, authenticated;

-- Lets the welcome page say a code is wrong before the sign-up form is filled in.
create function public.invite_valid(p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from link_private.invite_codes
                 where code = upper(trim(p_code)) and used < max_uses);
$$;
revoke all on function public.invite_valid(text) from public;
grant execute on function public.invite_valid(text) to anon, authenticated;

-- Every new account spends one use of a valid code. Accounts invited from the Supabase
-- dashboard (invited_at set) need no code.
create function link_private.require_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  given text := upper(trim(coalesce(new.raw_user_meta_data->>'invite', '')));
  spent text;
begin
  if new.invited_at is not null then return new; end if;
  update link_private.invite_codes set used = used + 1
    where code = given and used < max_uses
    returning code into spent;
  if spent is null then
    raise exception 'invite_required' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function link_private.require_invite() from public, anon, authenticated;
create trigger link_require_invite before insert on auth.users
  for each row execute function link_private.require_invite();

create function link_private.record_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  given text := upper(trim(coalesce(new.raw_user_meta_data->>'invite', '')));
begin
  if given <> '' and exists (select 1 from link_private.invite_codes where code = given) then
    insert into link_private.invite_redemptions(user_id, code) values (new.id, given)
    on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function link_private.record_invite() from public, anon, authenticated;
create trigger link_record_invite after insert on auth.users
  for each row execute function link_private.record_invite();

-- People without a code can leave an address; only the owner reads the list.
create table public.invite_requests (
  id bigint generated always as identity primary key,
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254),
  note text check (length(note) <= 500),
  created_at timestamptz not null default now()
);
alter table public.invite_requests enable row level security;
revoke all on public.invite_requests from public, anon, authenticated;
grant insert (email, note) on public.invite_requests to anon, authenticated;
create policy invite_request_insert on public.invite_requests for insert to anon, authenticated with check (true);

-- A fresh code like LKN-7Q4M-X2PA: no 0/O or 1/I/L to misread.
create function link_private.new_invite_code() returns text
language sql volatile set search_path = '' as $$
  select 'LKN-' || substr(c, 1, 4) || '-' || substr(c, 5, 4)
  from (select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '') as c
        from generate_series(1, 8)) x;
$$;
revoke all on function link_private.new_invite_code() from public, anon, authenticated;

-- What an invitation page shows: whether the code still works and who sent it.
create function public.invite_info(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('valid', c.used < c.max_uses, 'handle', p.handle, 'name', p.name)
  from link_private.invite_codes c left join public.profiles p on p.user_id = c.owner_id
  where c.code = upper(trim(p_code));
$$;
revoke all on function public.invite_info(text) from public;
grant execute on function public.invite_info(text) to anon, authenticated;

-- A member's own invitations. Sharing three works earns five codes, once.
create function public.my_invites() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  shared int;
begin
  if me is null then return null; end if;
  select count(*) into shared from public.link_shares where user_id = me;
  if shared >= 3 and not exists (select 1 from link_private.invite_codes where owner_id = me) then
    insert into link_private.invite_codes(code, owner_id, note)
    select link_private.new_invite_code(), me, 'earned by sharing three works'
    from generate_series(1, 5)
    on conflict do nothing;
  end if;
  return jsonb_build_object(
    'shared', shared,
    'needed', 3,
    'codes', coalesce((
      select jsonb_agg(jsonb_build_object('code', code, 'used', used >= max_uses) order by created_at, code)
      from link_private.invite_codes where owner_id = me), '[]'::jsonb));
end;
$$;
revoke all on function public.my_invites() from public;
grant execute on function public.my_invites() to authenticated;

-- Fifty single-use codes for the owner to hand out first.
insert into link_private.invite_codes(code)
select link_private.new_invite_code() from generate_series(1, 50)
on conflict do nothing;

commit;

-- To see the codes and who used them:
--   select c.code, c.note, c.used, c.max_uses, r.user_id
--   from link_private.invite_codes c left join link_private.invite_redemptions r using (code)
--   order by c.created_at;
-- To make more:  insert into link_private.invite_codes(code, note) values ('LKN-FRIEND-01', 'for Jun');
-- To read requests:  select * from public.invite_requests order by created_at desc;
