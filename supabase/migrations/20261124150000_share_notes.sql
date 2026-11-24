-- A note left while sharing belongs to that share. Several people can share one link and
-- each may leave a note; the link page opens its conversation with those notes, one per
-- sharer. Until now a note was only a comment written within two minutes of a share, and
-- visitors cannot read who wrote a comment, so they could not tell a note from the talk.
-- link_shares is readable by everyone, so recording the note there lets visitors see it,
-- signed by its sharer, without opening comment authors to them.
--
-- Needs 20261123140000_shares_and_frames.sql first. The site reads shares without note_id
-- until this is applied.
begin;

alter table public.link_shares
  add column note_id uuid references public.comments on delete set null;

-- Notes already written: a sharer's comment on the link within two minutes of their share.
update public.link_shares s set note_id = (
  select c.id from public.comments c
  where c.link_id = s.link_id and c.author_id = s.user_id
    and abs(extract(epoch from c.created_at - s.shared_at)) < 120
  order by c.created_at, c.id
  limit 1
)
where s.note_id is null;

-- Ties a comment to the caller's own share of the same link, once.
create function public.keep_share_note(p_link uuid, p_comment uuid) returns void
language sql security definer set search_path = '' as $$
  update public.link_shares s set note_id = p_comment
  where s.link_id = p_link and s.user_id = (select auth.uid()) and s.note_id is null
    and exists (
      select 1 from public.comments c
      where c.id = p_comment and c.link_id = p_link and c.author_id = (select auth.uid())
    );
$$;
revoke all on function public.keep_share_note(uuid, uuid) from public, anon;
grant execute on function public.keep_share_note(uuid, uuid) to authenticated;

-- The share form: the note is written as a comment and recorded on the share.
create or replace function public.share_link_with_mentions(p_url text,p_title text,p_cover text,p_body text,p_mentions jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  source_id uuid;
  note uuid;
begin
  source_id := public.share_link(p_url,p_title,'',p_cover);
  if length(trim(p_body)) > 0 then
    insert into public.comments(link_id,body,url_hints) values(source_id,trim(p_body),p_mentions)
      returning id into note;
    perform public.keep_share_note(source_id, note);
  end if;
  return source_id;
end;
$$;

commit;
