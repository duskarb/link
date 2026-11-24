-- Who has joined with each invitation, and how many places each one has left.
-- Read-only: paste into the SQL Editor to see whether a link has been used.
select c.code,
       coalesce(p.handle, '(no owner)') as owner,
       c.note,
       c.used, c.max_uses, c.max_uses - c.used as left,
       count(r.user_id) as joined,
       max(r.redeemed_at) as last_joined
from link_private.invite_codes c
left join public.profiles p on p.user_id = c.owner_id
left join link_private.invite_redemptions r on r.code = c.code
where c.owner_id is not null or c.note = 'owner link' or c.used > 0
group by c.code, p.handle, c.note, c.used, c.max_uses, c.created_at
order by c.created_at;

-- Accounts made since invitations began, and the code each one gave (blank = none recorded).
select u.created_at, u.email_confirmed_at is not null as confirmed,
       u.invited_at is not null as dashboard_invite,
       u.raw_user_meta_data->>'invite' as invite_given
from auth.users u
where u.created_at > now() - interval '3 days'
order by u.created_at desc;
