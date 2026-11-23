-- One invitation link can be sent to several people. A member who has shared three works gets
-- one personal link good for five sign-ups; the owner gets one link good for fifty.
begin;

create or replace function public.my_invites() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  shared int;
begin
  if me is null then return null; end if;
  select count(*) into shared from public.link_shares where user_id = me;
  if shared >= 3 and not exists (select 1 from link_private.invite_codes where owner_id = me) then
    insert into link_private.invite_codes(code, owner_id, note, max_uses)
    values (link_private.new_invite_code(), me, 'earned by sharing three works', 5)
    on conflict do nothing;
  end if;
  return jsonb_build_object(
    'shared', shared,
    'needed', 3,
    'codes', coalesce((
      select jsonb_agg(jsonb_build_object('code', code, 'left', greatest(max_uses - used, 0), 'uses', max_uses)
                       order by created_at, code)
      from link_private.invite_codes where owner_id = me), '[]'::jsonb));
end;
$$;
revoke all on function public.my_invites() from public;
grant execute on function public.my_invites() to authenticated;

-- The owner's own link, good for fifty people.
insert into link_private.invite_codes(code, note, max_uses)
values (link_private.new_invite_code(), 'owner link', 50);

commit;

-- The owner's link:
--   select 'https://lakuna.app/invite/' || code as link, max_uses - used as left
--   from link_private.invite_codes where note = 'owner link';
-- Any code can be widened later:  update link_private.invite_codes set max_uses = 100 where code = 'LKN-…';
