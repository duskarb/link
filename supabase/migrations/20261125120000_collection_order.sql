-- A collection's own order: its keeper decides which work comes first, and Play from the start
-- and the ← → walk follow it.
--
-- collection_items.position holds the place the keeper gave each work. It starts empty: a
-- collection nobody has reordered keeps reading in the order its links were added, and a work
-- saved after a reorder (position null) joins the end, in the order it was added. The app sorts
-- by position (nulls last), then added_at.
--
-- Only the keeper may set it, by the same rule that lets them fill and empty the collection
-- (fill_own_collection / empty_own_collection in 20261123100000_profiles_and_collections.sql).
-- reorder_collection writes a whole order in one go, so a half-saved order never shows.
--
-- Needs 20261123100000_profiles_and_collections.sql first. The site works before this is
-- applied (collections read in the order added), but Reorder cannot save until it is.
begin;

alter table public.collection_items add column if not exists position integer
  check (position is null or position >= 0);
comment on column public.collection_items.position is
  'Place in the collection, set by its owner; null reads after the placed ones, by added_at.';

grant update(position) on public.collection_items to authenticated;
drop policy if exists order_own_collection on public.collection_items;
create policy order_own_collection on public.collection_items for update to authenticated
  using (exists (select 1 from public.collections c
                 where c.id = collection_id and c.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.collections c
                      where c.id = collection_id and c.owner_id = (select auth.uid())));

-- p_links: the collection's links, first to last. A link not named (one saved meanwhile in
-- another tab) loses its place and reads at the end; a link not in the collection is ignored.
create or replace function public.reorder_collection(p_collection uuid, p_links uuid[])
returns void language plpgsql security invoker set search_path='' as $$
begin
  if not exists (select 1 from public.collections c
                 where c.id = p_collection and c.owner_id = (select auth.uid())) then
    raise exception 'Only the keeper of a collection can reorder it.' using errcode = '42501';
  end if;
  update public.collection_items i
     set position = case when o.ord is null then null else (o.ord - 1)::integer end
    from public.collection_items x
    left join unnest(p_links) with ordinality as o(link_id, ord) on o.link_id = x.link_id
   where x.collection_id = p_collection
     and i.collection_id = x.collection_id and i.link_id = x.link_id;
end;
$$;
revoke all on function public.reorder_collection(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_collection(uuid, uuid[]) to authenticated;

commit;
