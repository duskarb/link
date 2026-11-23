-- The owner's link, good for fifty sign-ups, belongs to @duskarb, so it shows under Invite in
-- the top bar and in Settings like any member's link.
update link_private.invite_codes
set owner_id = (select user_id from public.profiles where handle = 'duskarb')
where note = 'owner link' and owner_id is null;
