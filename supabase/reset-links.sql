-- Start over with no websites: removes every link and everything attached to it
-- (shares, comments, saved-in-collection entries, reports, page readings, similar works),
-- then the collections left empty. Accounts, profiles and invitations stay.
-- This cannot be undone.
begin;
truncate public.links cascade;
delete from public.collections;
commit;
