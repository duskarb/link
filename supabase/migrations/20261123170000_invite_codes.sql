-- Sign-up is by invitation: a new account needs an invite code the owner handed out.
-- Sized for a small circle (about 50 people): plain codes in a private table, no waitlist machinery.
begin;

create table link_private.invite_codes (
  code text primary key check (code ~ '^[A-Z0-9-]{4,32}$'),
  note text,                          -- who it was meant for, for the owner's own memory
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

-- Fifty single-use codes to start, like LKN-7Q4M-X2PA.
insert into link_private.invite_codes(code)
select 'LKN-' || substr(c, 1, 4) || '-' || substr(c, 5, 4)
from (
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '') as c
  from generate_series(1, 50) as g(n), generate_series(1, 8) as h(k)
  group by n
) codes
on conflict do nothing;

commit;

-- To see the codes and who used them:
--   select c.code, c.note, c.used, c.max_uses, r.user_id
--   from link_private.invite_codes c left join link_private.invite_redemptions r using (code)
--   order by c.created_at;
-- To make more:  insert into link_private.invite_codes(code, note) values ('LKN-FRIEND-01', 'for Jun');
-- To read requests:  select * from public.invite_requests order by created_at desc;
