-- Likes: a quiet way to tell whoever shared a link that it reached you. A member taps the heart
-- on a link page; everyone who shared that link gets a notice under Activity ("Mina liked …"),
-- and on their own link page sees who liked it. Nobody else sees a like, and no count is shown
-- anywhere: likes never order the feed, recommendations or anything else (docs/ia.md).
--
-- Who may read a like: the person who gave it, and the sharers of the link (through
-- link_likers below). Visitors and other members cannot.
--
-- Needs 20261124120000_notifications.sql first (and so 20261123140000_shares_and_frames.sql).
-- Until this is applied the heart stays out of sight and nothing errors.
begin;

create table public.likes (
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  link_id uuid not null references public.links on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, link_id)
);
create index likes_by_link on public.likes (link_id, created_at desc);

alter table public.likes enable row level security;
revoke all on public.likes from public, anon, authenticated;
grant select, delete on public.likes to authenticated;
grant insert (link_id) on public.likes to authenticated;
create policy read_own_likes on public.likes for select to authenticated
  using (user_id = (select auth.uid()));
create policy add_own_likes on public.likes for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy remove_own_likes on public.likes for delete to authenticated
  using (user_id = (select auth.uid()));

-- Notices may now say someone liked a link you shared.
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('comment', 'share', 'collect', 'like'));

-- Someone liked a link you shared: one notice per person and link, never for your own like.
create function link_private.notify_like() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, actor_id, kind, link_id)
  select s, new.user_id, 'like', new.link_id
  from link_private.sharers_of(new.link_id) s
  where s <> new.user_id
    and not exists (select 1 from public.notifications n
                    where n.user_id = s and n.actor_id = new.user_id
                      and n.kind = 'like' and n.link_id = new.link_id);
  return null;
end;
$$;
create trigger notify_like after insert on public.likes
  for each row execute function link_private.notify_like();

-- Taking a like back takes its notice back too, so tapping twice leaves nothing behind.
create function link_private.unnotify_like() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.notifications
  where kind = 'like' and actor_id = old.user_id and link_id = old.link_id;
  return null;
end;
$$;
create trigger unnotify_like after delete on public.likes
  for each row execute function link_private.unnotify_like();

revoke all on function link_private.notify_like(), link_private.unnotify_like()
  from public, anon, authenticated;

-- Who liked a link, for its sharers only: everyone else gets nothing. Newest first, no count.
create function public.link_likers(p_link uuid)
returns table (handle text, name text, liked_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.handle, p.name, k.created_at
  from public.likes k
  join public.profiles p on p.user_id = k.user_id
  where k.link_id = p_link
    and k.user_id <> (select auth.uid())
    and (select auth.uid()) in (select link_private.sharers_of(p_link))
  order by k.created_at desc
  limit 200;
$$;
revoke all on function public.link_likers(uuid) from public, anon;
grant execute on function public.link_likers(uuid) to authenticated;

commit;
