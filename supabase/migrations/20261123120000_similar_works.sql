-- Similar works: each shared page is read once and described by what it is
-- (its words, the techniques it runs, its site). Works are related only by that
-- content, never by views, likes or other activity. The analyze-links Edge
-- Function writes both tables with the service role; everyone can read them.
begin;

create table public.link_features (
  link_id uuid primary key references public.links on delete cascade,
  status text not null check (status in ('ok', 'unreachable', 'not_html')),
  site text not null default '',
  description text check (length(description) <= 500),
  lang text check (length(lang) <= 16),
  tech text[] not null default '{}' check (cardinality(tech) <= 40),
  terms jsonb not null default '{}'
    check (jsonb_typeof(terms) = 'object' and octet_length(terms::text) <= 32768),
  analyzed_at timestamptz not null default now()
);

create table public.link_similar (
  link_id uuid not null references public.links on delete cascade,
  similar_id uuid not null references public.links on delete cascade,
  score real not null check (score > 0 and score <= 1),
  -- {"tech": ["three.js"], "terms": ["grid"], "site": false}: what the two works share.
  reasons jsonb not null default '{}' check (jsonb_typeof(reasons) = 'object'),
  primary key (link_id, similar_id),
  check (link_id <> similar_id)
);
create index link_similar_rank on public.link_similar (link_id, score desc);
create index link_similar_reverse on public.link_similar (similar_id);

alter table public.link_features enable row level security;
alter table public.link_similar enable row level security;
revoke all on public.link_features, public.link_similar from public, anon, authenticated;
grant select (link_id, status, site, tech, analyzed_at) on public.link_features to anon, authenticated;
grant select on public.link_similar to anon, authenticated;
create policy read_link_features on public.link_features for select to anon, authenticated using (true);
create policy read_link_similar on public.link_similar for select to anon, authenticated using (true);

-- Keep only each work's twelve closest works after every write.
create function link_private.trim_link_similar() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.link_similar s
  using (
    select link_id, similar_id,
      row_number() over (partition by link_id order by score desc, similar_id) as place
    from public.link_similar
    where link_id in (select distinct link_id from changed_rows)
  ) ranked
  where s.link_id = ranked.link_id and s.similar_id = ranked.similar_id and ranked.place > 12;
  return null;
end;
$$;
revoke all on function link_private.trim_link_similar() from public, anon, authenticated;
create trigger trim_link_similar after insert on public.link_similar
  referencing new table as changed_rows
  for each statement execute function link_private.trim_link_similar();

-- Links that have never been read, or were read long ago, newest shares first.
create function public.links_to_analyze(p_limit integer)
returns table (id uuid, url text, title text)
language sql stable security invoker set search_path = '' as $$
  select l.id, l.url, l.title
  from public.links l
  left join public.link_features f on f.link_id = l.id
  where f.link_id is null or f.analyzed_at < now() - interval '90 days'
  order by f.analyzed_at nulls first, l.created_at desc
  limit least(greatest(p_limit, 1), 50);
$$;
revoke all on function public.links_to_analyze(integer) from public, anon, authenticated;
grant execute on function public.links_to_analyze(integer) to service_role;

commit;
