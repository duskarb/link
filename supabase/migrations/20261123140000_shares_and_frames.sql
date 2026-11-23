-- One URL, one page, many sharers. Sharing a URL that is already here adds you beside
-- the people who shared it before; a sharer is not the work's maker. A sharer can take
-- their own share back. The page goes when its last sharer leaves, unless other people
-- have talked there: then it stays as a record of that conversation, with no sharer.
--
-- Also records whether a page lets itself be shown inside another site, so a link that
-- refuses (X-Frame-Options, CSP frame-ancestors) is shown as a record with a way out.
begin;

create table public.link_shares (
  link_id uuid not null references public.links on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  shared_at timestamptz not null default now(),
  primary key (link_id, user_id)
);
create index link_shares_by_user on public.link_shares (user_id, shared_at desc);
alter table public.link_shares enable row level security;
revoke all on public.link_shares from public, anon, authenticated;
grant select on public.link_shares to anon, authenticated;
grant insert (link_id) on public.link_shares to authenticated;
create policy read_link_shares on public.link_shares for select to anon, authenticated using (true);
create policy add_own_share on public.link_shares for insert to authenticated with check
  (user_id = (select auth.uid()) and coalesce((select auth.jwt())->>'is_anonymous','false')='false');
-- Removing goes through unshare_link below, so the page and links.shared_by stay consistent.

insert into public.link_shares (link_id, user_id, shared_at)
  select id, shared_by, created_at from public.links where shared_by is not null
  on conflict do nothing;

-- Sharing records the sharer every time, also when the URL is already here.
create or replace function public.share_link(p_url text,p_title text,p_body text,p_cover text default null) returns uuid
language plpgsql security invoker set search_path='' as $$
declare link_uuid uuid;
begin
  insert into public.links(url,title,cover_url,shared_by)
  values(p_url,coalesce(nullif(trim(p_title),''),left(split_part(p_url,'/',3),120)),nullif(trim(p_cover),''),auth.uid())
  on conflict(url) do nothing;
  select id into strict link_uuid from public.links where url=p_url;
  insert into public.link_shares(link_id) values (link_uuid) on conflict do nothing;
  if length(trim(p_body))>0 then perform public.add_comment(link_uuid,p_body); end if;
  return link_uuid;
end;
$$;

-- Take back your own share. Returns true when the page itself is gone.
create function public.unshare_link(p_link uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  next_sharer uuid;
begin
  if me is null then raise exception 'Log in to remove a share.'; end if;
  delete from public.link_shares where link_id = p_link and user_id = me;
  if not found then raise exception 'You have not shared this link.'; end if;
  select user_id into next_sharer from public.link_shares
    where link_id = p_link order by shared_at limit 1;
  if next_sharer is not null then
    update public.links set shared_by = next_sharer where id = p_link and shared_by = me;
    return false;
  end if;
  -- Nobody shares it any more. Other people's words keep the page as a record.
  if exists (select 1 from public.comments where link_id = p_link and author_id <> me) then
    update public.links set shared_by = null where id = p_link;
    return false;
  end if;
  delete from public.links where id = p_link;
  return true;
end;
$$;
revoke all on function public.unshare_link(uuid) from public, anon;
grant execute on function public.unshare_link(uuid) to authenticated;

-- 'open': nothing in the headers forbids framing. 'blocked': the site refuses to be framed.
alter table public.link_features add column frame text check (frame in ('open', 'blocked'));
grant select (frame) on public.link_features to anon, authenticated;

-- Pages read before this check are read again so they get one.
create or replace function public.links_to_analyze(p_limit integer)
returns table (id uuid, url text, title text)
language sql stable security invoker set search_path = '' as $$
  select l.id, l.url, l.title
  from public.links l
  left join public.link_features f on f.link_id = l.id
  where f.link_id is null or f.analyzed_at < now() - interval '90 days'
    or (f.status = 'ok' and f.frame is null)
  order by f.analyzed_at nulls first, l.created_at desc
  limit least(greatest(p_limit, 1), 50);
$$;

commit;
