create table public.comment_links (
  comment_id uuid not null references public.comments(id) on delete cascade,
  start_at integer not null,
  literal text not null,
  target_id uuid not null references public.links(id) on delete cascade,
  primary key (comment_id, start_at)
);
create index comment_links_target on public.comment_links(target_id);
alter table public.comment_links enable row level security;
revoke all on public.comment_links from public, anon, authenticated;
grant select on public.comment_links to anon, authenticated;
create policy read_comment_links on public.comment_links for select to anon, authenticated using (true);

-- URL hints carry WHATWG canonical forms from the same parser as the share form.
-- They are only consumed for literals actually found in the comment body.
alter table public.comments add column url_hints jsonb
  check (jsonb_typeof(url_hints) = 'object' and octet_length(url_hints::text) <= 65536);
grant insert(url_hints), update(url_hints) on public.comments to authenticated;

-- Legacy clients and historical rows provide no hints. Resolve ordinary absolute
-- addresses here as well; never make a network request while a comment is saved.
create function link_private.fallback_comment_url(raw text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  parts text[];
  authority text;
  path text;
  query_string text;
begin
  parts := regexp_match(raw, '^(https?)://([^/?#]+)([^?#]*)(?:\?([^#]*))?(#.*)?$', 'i');
  if parts is null or parts[2] !~ '^[^@:[:space:]]+\.[^@:[:space:]]+(:[0-9]+)?$' then return null; end if;
  authority := lower(parts[2]);
  if lower(parts[1])='https' then authority := regexp_replace(authority, ':443$', '');
  else authority := regexp_replace(authority, ':80$', ''); end if;
  path := coalesce(nullif(parts[3], ''), '/');
  select string_agg(param, '&' order by ord) into query_string
    from unnest(string_to_array(parts[4], '&')) with ordinality as q(param,ord)
    where split_part(param,'=',1) !~* '^(utm_.+|fbclid|gclid)$';
  return lower(parts[1]) || '://' || authority || path ||
    coalesce('?' || query_string,'') || coalesce(parts[5],'');
end;
$$;

create function link_private.sync_comment_links() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  hit text[];
  token text;
  trimmed text;
  canonical text;
  cursor_pos integer := 1;
  token_start integer;
  target uuid;
begin
  delete from public.comment_links where comment_id = new.id;
  for hit in select regexp_matches(new.body, $pattern$(https?://[^[:space:]<>"'`“”‘’「」〈〉]+)$pattern$, 'gi')
  loop
    token_start := cursor_pos + strpos(substr(new.body, cursor_pos), hit[1]) - 1;
    cursor_pos := token_start + char_length(hit[1]);
    token := hit[1];
    loop
      trimmed := token;
      token := rtrim(token, '.,!?:;。，！？；：、…');
      if right(token,1)=')' and length(replace(token,')','')) < length(replace(token,'(','')) or
         right(token,1)=']' and length(replace(token,']','')) < length(replace(token,'[','')) or
         right(token,1)='}' and length(replace(token,'}','')) < length(replace(token,'{','')) then
        token := left(token,-1);
      end if;
      exit when token=trimmed;
    end loop;
    if new.url_hints ? token then
      canonical := new.url_hints ->> token;
    elsif new.url_hints is null then
      canonical := link_private.fallback_comment_url(token);
    else
      continue;
    end if;
    if canonical is null or length(canonical)>2048 or canonical !~ '^https?://[^/@[:space:]]+\.[^/@[:space:]]+([/?#][^[:space:]]*)?$' then continue; end if;
    insert into public.links(url,title)
      values (canonical, left(split_part(split_part(canonical,'/',3),':',1),120))
      on conflict(url) do nothing;
    select id into strict target from public.links where url=canonical;
    insert into public.comment_links(comment_id,start_at,literal,target_id)
      values(new.id,token_start-1,token,target);
  end loop;
  return null;
end;
$$;
revoke all on function link_private.sync_comment_links(), link_private.fallback_comment_url(text)
  from public, anon, authenticated;
create trigger sync_comment_links after insert or update of body,url_hints on public.comments
  for each row execute function link_private.sync_comment_links();

-- A distinct RPC keeps the existing share_link signature available to old clients.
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
revoke all on function public.share_link_with_mentions(text,text,text,text,jsonb) from public,anon;
grant execute on function public.share_link_with_mentions(text,text,text,text,jsonb) to authenticated;

update public.comments set body=body where body ~* 'https?://';
