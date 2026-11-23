-- Recommendations for one work, in a single call. Two kinds of connection are blended:
--
--   together: works that people saved in the same collections. Each person counts
--             once, however many collections they keep, and the count is normalised
--             by how widely each work is collected (cosine), so a work that is in many
--             collections is not pushed everywhere. This is a connection, not a metric.
--   machine:  link_similar, written by the analyze-links function from each page's
--             words and techniques. It fills the gaps while collections are few.
--
-- The more people have collected a work, the more its "together" signal counts:
-- weight = collectors / (collectors + 3). A work nobody has collected uses only the
-- machine signal. Nothing reads views, likes or other activity.
begin;

create function public.recommend_links(p_link uuid, p_limit integer default 6)
returns table (link_id uuid, score real, reasons jsonb)
language sql stable security invoker set search_path = '' as $$
  with mine as (
    select ci.collection_id, c.owner_id, c.title, ci.added_at
    from public.collection_items ci
    join public.collections c on c.id = ci.collection_id
    where ci.link_id = p_link
  ),
  reach as (
    select count(distinct owner_id)::float8 as n from mine
  ),
  together as (
    select o.link_id,
      count(distinct m.owner_id)::float8 as shared,
      (array_agg(jsonb_build_object('id', m.collection_id, 'title', m.title)
        order by greatest(m.added_at, o.added_at) desc, m.collection_id))[1] as example
    from mine m
    join public.collection_items o on o.collection_id = m.collection_id and o.link_id <> p_link
    group by o.link_id
  ),
  together_scored as (
    select t.link_id, t.shared, t.example,
      t.shared / sqrt((select n from reach) * count(distinct c.owner_id)::float8) as score
    from together t
    join public.collection_items ci on ci.link_id = t.link_id
    join public.collections c on c.id = ci.collection_id
    group by t.link_id, t.shared, t.example
  ),
  machine as (
    select s.similar_id as link_id, s.score::float8 as score, s.reasons
    from public.link_similar s
    where s.link_id = p_link
  ),
  blend as (
    select n / (n + 3) as alpha from reach
  )
  select coalesce(t.link_id, m.link_id) as link_id,
    least(1, (select alpha from blend) * coalesce(t.score, 0)
      + (1 - (select alpha from blend)) * coalesce(m.score, 0))::real as score,
    coalesce(m.reasons, '{}'::jsonb)
      || case when t.link_id is null then '{}'::jsonb
         else jsonb_build_object('together', t.shared::int, 'collection', t.example) end as reasons
  from together_scored t
  full join machine m on m.link_id = t.link_id
  order by 2 desc, 1
  limit least(greatest(coalesce(p_limit, 6), 1), 24);
$$;
revoke all on function public.recommend_links(uuid, integer) from public;
grant execute on function public.recommend_links(uuid, integer) to anon, authenticated;

commit;
