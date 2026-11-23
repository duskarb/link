begin;
alter table public.links add column cover_url text check (cover_url is null or (cover_url like 'https://%' and length(cover_url)<=2048));
grant select(cover_url) on public.links to anon;
grant insert(cover_url) on public.links to authenticated;
drop function public.share_link(text,text,text);
create function public.share_link(p_url text,p_title text,p_body text,p_cover text default null) returns uuid language plpgsql security invoker set search_path='' as $$
declare link_uuid uuid;
begin
  insert into public.links(url,title,cover_url) values(p_url,coalesce(nullif(trim(p_title),''),left(split_part(p_url,'/',3),120)),nullif(trim(p_cover),''))
  on conflict(url) do nothing;
  select id into strict link_uuid from public.links where url=p_url;
  if length(trim(p_body))>0 then perform public.add_comment(link_uuid,p_body); end if;
  return link_uuid;
end;
$$;
revoke all on function public.share_link(text,text,text,text) from public,anon;
grant execute on function public.share_link(text,text,text,text) to authenticated;
commit;
