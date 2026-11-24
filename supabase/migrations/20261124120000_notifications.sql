-- Activity: a quiet reason to come back. When someone else comments on a link you shared,
-- shares the same link, or keeps it in a collection, the database writes you a notice. Only
-- you can read yours. Nothing is sent by email or push; the site shows them under Activity.
--
-- Notices are written by triggers on comments, link_shares and collection_items, never by the
-- browser, and never for your own actions. Needs 20261123140000_shares_and_frames.sql first
-- (link_shares says who shared a link).
begin;

create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,      -- who is told
  actor_id uuid not null references auth.users on delete cascade,     -- who did it
  kind text not null check (kind in ('comment', 'share', 'collect')),
  link_id uuid not null references public.links on delete cascade,
  comment_id uuid references public.comments on delete set null,
  collection_id uuid references public.collections on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_for_user on public.notifications (user_id, created_at desc);
create index notifications_unread on public.notifications (user_id) where read_at is null;

alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;
grant select on public.notifications to authenticated;
create policy read_own_notifications on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
-- No insert, update or delete for anyone: triggers write them, read_notifications marks them.

-- Everyone who shared a link, by link_shares and by the link's own sharer.
create function link_private.sharers_of(p_link uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select user_id from public.link_shares where link_id = p_link
  union
  select shared_by from public.links where id = p_link and shared_by is not null;
$$;
revoke all on function link_private.sharers_of(uuid) from public, anon, authenticated;

-- Someone commented on a link you shared. A note left while sharing a link again rides on
-- that share's notice instead of making a second one.
create function link_private.notify_comment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications set comment_id = new.id
  where kind = 'share' and link_id = new.link_id and actor_id = new.author_id
    and comment_id is null and created_at = now();
  insert into public.notifications (user_id, actor_id, kind, link_id, comment_id)
  select s, new.author_id, 'comment', new.link_id, new.id
  from link_private.sharers_of(new.link_id) s
  where s <> new.author_id
    and not exists (select 1 from public.notifications n
                    where n.user_id = s and n.comment_id = new.id);
  return null;
end;
$$;
create trigger notify_comment after insert on public.comments
  for each row execute function link_private.notify_comment();

-- Someone shared a link you shared before them.
create function link_private.notify_share() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, actor_id, kind, link_id)
  select s, new.user_id, 'share', new.link_id
  from link_private.sharers_of(new.link_id) s
  where s <> new.user_id;
  return null;
end;
$$;
create trigger notify_share after insert on public.link_shares
  for each row execute function link_private.notify_share();

-- Someone kept a link you shared in one of their collections.
create function link_private.notify_collect() returns trigger
language plpgsql security definer set search_path = '' as $$
declare keeper uuid;
begin
  select owner_id into keeper from public.collections where id = new.collection_id;
  if keeper is null then return null; end if;
  insert into public.notifications (user_id, actor_id, kind, link_id, collection_id)
  select s, keeper, 'collect', new.link_id, new.collection_id
  from link_private.sharers_of(new.link_id) s
  where s <> keeper;
  return null;
end;
$$;
create trigger notify_collect after insert on public.collection_items
  for each row execute function link_private.notify_collect();

revoke all on function link_private.notify_comment(), link_private.notify_share(),
  link_private.notify_collect() from public, anon, authenticated;

-- Your notices, newest first, with what the page needs to show them. A notice whose comment
-- was deleted, or whose link has left the collection, is left out.
create function public.my_notifications(p_limit integer default 50)
returns table (
  id bigint, kind text, created_at timestamptz, read_at timestamptz,
  link_id uuid, link_title text, link_cover text,
  actor_handle text, actor_name text,
  comment_body text, collection_id uuid, collection_title text
)
language sql stable security invoker set search_path = '' as $$
  select n.id, n.kind, n.created_at, n.read_at,
         l.id, l.title, l.cover_url,
         p.handle, p.name,
         left(c.body, 200), k.id, k.title
  from public.notifications n
  join public.links l on l.id = n.link_id
  left join public.profiles p on p.user_id = n.actor_id
  left join public.comments c on c.id = n.comment_id
  left join public.collections k on k.id = n.collection_id
  where n.user_id = (select auth.uid())
    and (n.kind <> 'comment' or c.id is not null)
    and (n.kind <> 'collect' or exists (select 1 from public.collection_items i
                                         where i.collection_id = n.collection_id and i.link_id = n.link_id))
  order by n.created_at desc, n.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

-- How many of your notices are new.
create function public.unread_notifications() returns integer
language sql stable security invoker set search_path = '' as $$
  select count(*)::integer from public.notifications
  where user_id = (select auth.uid()) and read_at is null;
$$;

-- Opening Activity marks everything as read.
create function public.read_notifications() returns void
language sql security definer set search_path = '' as $$
  update public.notifications set read_at = now()
  where user_id = (select auth.uid()) and read_at is null;
$$;

revoke all on function public.my_notifications(integer), public.unread_notifications(),
  public.read_notifications() from public, anon;
grant execute on function public.my_notifications(integer), public.unread_notifications(),
  public.read_notifications() to authenticated;

commit;
