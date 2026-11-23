-- Public profiles give a member a place of their own: the links they shared and
-- the collections they keep. Collections hold anyone's link, so saving someone
-- else's work and grouping your own are the same gesture.
begin;

create table public.profiles (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  handle text not null unique check (handle ~ '^[a-z0-9][a-z0-9_]{1,22}[a-z0-9]$'),
  name text check (name is null or length(trim(name)) between 1 and 60),
  bio text check (bio is null or length(bio) <= 280),
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant insert(handle, name, bio), update(handle, name, bio) on public.profiles to authenticated;
create policy read_profiles on public.profiles for select to anon, authenticated using (true);
create policy create_own_profile on public.profiles for insert to authenticated with check
  (user_id = (select auth.uid()) and coalesce((select auth.jwt())->>'is_anonymous','false')='false');
create policy edit_own_profile on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Who put a link on the index. Links added by a mention inside a comment carry no
-- sharer, so quoting an address never claims the work as your own.
alter table public.links add column shared_by uuid references auth.users on delete set null;
grant select(shared_by) on public.links to anon;
grant insert(shared_by) on public.links to authenticated;
create index links_by_sharer on public.links(shared_by, created_at desc);
drop policy create_links on public.links;
create policy create_links on public.links for insert to authenticated with check
  ((select auth.uid()) is not null and coalesce((select auth.jwt())->>'is_anonymous','false')='false'
   and (shared_by is null or shared_by = (select auth.uid())));

create table public.collections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null check (length(trim(title)) between 1 and 80),
  description text check (description is null or length(description) <= 280),
  created_at timestamptz not null default now()
);
create index collections_by_owner on public.collections(owner_id, created_at desc);
create table public.collection_items (
  collection_id uuid not null references public.collections on delete cascade,
  link_id uuid not null references public.links on delete cascade,
  added_at timestamptz not null default now(),
  primary key (collection_id, link_id)
);
create index collection_items_by_link on public.collection_items(link_id);
alter table public.collections enable row level security;
alter table public.collection_items enable row level security;
revoke all on public.collections, public.collection_items from public, anon, authenticated;
grant select on public.collections, public.collection_items to anon, authenticated;
grant insert(title, description), update(title, description), delete on public.collections to authenticated;
grant insert(collection_id, link_id), delete on public.collection_items to authenticated;
create policy read_collections on public.collections for select to anon, authenticated using (true);
create policy create_collections on public.collections for insert to authenticated with check
  (owner_id = (select auth.uid()) and coalesce((select auth.jwt())->>'is_anonymous','false')='false');
create policy edit_own_collection on public.collections for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy delete_own_collection on public.collections for delete to authenticated
  using (owner_id = (select auth.uid()));

create policy read_collection_items on public.collection_items for select to anon, authenticated using (true);
create policy fill_own_collection on public.collection_items for insert to authenticated with check
  (exists (select 1 from public.collections c
           where c.id = collection_id and c.owner_id = (select auth.uid())));
create policy empty_own_collection on public.collection_items for delete to authenticated
  using (exists (select 1 from public.collections c
                 where c.id = collection_id and c.owner_id = (select auth.uid())));

-- The share form records the sharer; the older signatures keep working unchanged.
drop function public.share_link_with_mentions(text,text,text,text,jsonb);
drop function public.share_link(text,text,text,text);
create function public.share_link(p_url text,p_title text,p_body text,p_cover text default null) returns uuid
language plpgsql security invoker set search_path='' as $$
declare link_uuid uuid;
begin
  insert into public.links(url,title,cover_url,shared_by)
  values(p_url,coalesce(nullif(trim(p_title),''),left(split_part(p_url,'/',3),120)),nullif(trim(p_cover),''),auth.uid())
  on conflict(url) do nothing;
  select id into strict link_uuid from public.links where url=p_url;
  if length(trim(p_body))>0 then perform public.add_comment(link_uuid,p_body); end if;
  return link_uuid;
end;
$$;
create function public.share_link_with_mentions(p_url text,p_title text,p_cover text,p_body text,p_mentions jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare source_id uuid;
begin
  source_id := public.share_link(p_url,p_title,'',p_cover);
  if length(trim(p_body)) > 0 then
    insert into public.comments(link_id,body,url_hints) values(source_id,trim(p_body),p_mentions);
  end if;
  return source_id;
end;
$$;
revoke all on function public.share_link(text,text,text,text),
  public.share_link_with_mentions(text,text,text,text,jsonb) from public,anon;
grant execute on function public.share_link(text,text,text,text),
  public.share_link_with_mentions(text,text,text,text,jsonb) to authenticated;

commit;
