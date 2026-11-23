-- Apply to a new project. Add an invited user's auth.users.id to members.
begin;
create table public.members (
  user_id uuid primary key references auth.users on delete cascade
);
create table public.links (
  id uuid primary key default gen_random_uuid(),
  url text not null unique check (length(url) <= 2048 and url ~ '^https?://[^/@[:space:]]+\.[^/@[:space:]]+([/?#][^[:space:]]*)?$'),
  title text not null check (length(trim(title)) between 1 and 120),
  created_at timestamptz not null default now()
);
create table public.comments (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references public.links on delete cascade,
  author_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text generated always as ('Reader ' || left(author_id::text,4)) stored,
  body text not null check(length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index comments_for_link on public.comments(link_id,created_at);
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references public.links on delete cascade,
  comment_id uuid references public.comments on delete cascade,
  author_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.members enable row level security;
alter table public.links enable row level security;
alter table public.comments enable row level security;
alter table public.reports enable row level security;
revoke all on public.members,public.links,public.comments,public.reports from public, anon, authenticated;
grant select on public.members,public.links,public.comments to authenticated;
grant insert(url,title) on public.links to authenticated;
grant insert(link_id,body),update(body),delete on public.comments to authenticated;
grant insert(link_id,comment_id) on public.reports to authenticated;
create policy self_membership on public.members for select to authenticated using (user_id=(select auth.uid()));
create policy read_links on public.links for select to authenticated using (exists(select 1 from public.members));
create policy create_links on public.links for insert to authenticated with check (exists(select 1 from public.members));
create policy read_comments on public.comments for select to authenticated using (exists(select 1 from public.members));
create policy create_comments on public.comments for insert to authenticated with check (author_id=(select auth.uid()) and exists(select 1 from public.members));
create policy edit_own_comment on public.comments for update to authenticated using (author_id=(select auth.uid()) and exists(select 1 from public.members)) with check (author_id=(select auth.uid()) and exists(select 1 from public.members));
create policy delete_own_comment on public.comments for delete to authenticated using (author_id=(select auth.uid()) and exists(select 1 from public.members));
create policy submit_report on public.reports for insert to authenticated with check (author_id=(select auth.uid()) and exists(select 1 from public.members));
create function public.add_comment(p_link uuid,p_body text) returns void language sql security invoker set search_path='' as $$
  insert into public.comments(link_id,body) values(p_link,trim(p_body));
$$;
create function public.share_link(p_url text,p_title text,p_body text) returns uuid language plpgsql security invoker set search_path='' as $$
declare link_uuid uuid;
begin
  insert into public.links(url,title) values(p_url,coalesce(nullif(trim(p_title),''),left(split_part(split_part(p_url,'/',3),'?',1),120)))
  on conflict(url) do nothing;
  select id into strict link_uuid from public.links where url=p_url;
  if length(trim(p_body))>0 then perform public.add_comment(link_uuid,p_body); end if;
  return link_uuid;
end;
$$;
revoke all on function public.add_comment(uuid,text), public.share_link(text,text,text) from public,anon;
grant execute on function public.add_comment(uuid,text), public.share_link(text,text,text) to authenticated;
commit;
