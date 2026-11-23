begin;
drop trigger link_invited_member on auth.users;
drop function link_private.accept_invited_member();
drop policy self_membership on public.members;
drop policy read_links on public.links;
drop policy read_comments on public.comments;
drop policy create_links on public.links;
drop policy create_comments on public.comments;
drop policy edit_own_comment on public.comments;
drop policy delete_own_comment on public.comments;
drop policy submit_report on public.reports;
revoke all on public.members from authenticated;

-- Keep raw identity and moderation records out of unauthenticated reads.
grant select(id,url,title,created_at) on public.links to anon;
grant select(id,link_id,name,body,created_at) on public.comments to anon;
create policy read_links on public.links for select to anon,authenticated using(true);
create policy read_comments on public.comments for select to anon,authenticated using(true);
create policy create_links on public.links for insert to authenticated with check
  ((select auth.uid()) is not null and coalesce((select auth.jwt())->>'is_anonymous','false')='false');
create policy create_comments on public.comments for insert to authenticated with check
  (author_id=(select auth.uid()) and coalesce((select auth.jwt())->>'is_anonymous','false')='false');
create policy edit_own_comment on public.comments for update to authenticated using (author_id=(select auth.uid())) with check(author_id=(select auth.uid()));
create policy delete_own_comment on public.comments for delete to authenticated using(author_id=(select auth.uid()));
create policy submit_report on public.reports for insert to authenticated with check
  (author_id=(select auth.uid()) and coalesce((select auth.jwt())->>'is_anonymous','false')='false');
commit;
