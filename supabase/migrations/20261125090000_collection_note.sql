-- A curator's note: the keeper's own words on why these links sit together and how to walk
-- through them. It lives in collections.description, which already exists and which only the
-- keeper can write (grant insert/update(title, description) and the edit_own_collection
-- policy in 20261123100000_profiles_and_collections.sql), so nothing about who may write it
-- changes. 280 characters was room for a subtitle, not a note: this makes room for a few
-- short paragraphs, and keeps an empty note as null.
--
-- Needs 20261123100000_profiles_and_collections.sql first. The site works before this is
-- applied, but a note over 280 characters is refused until it is.
begin;

alter table public.collections drop constraint if exists collections_description_check;
update public.collections set description = null
  where description is not null and length(trim(description)) = 0;
alter table public.collections add constraint collections_description_check
  check (description is null or length(trim(description)) between 1 and 1000);

comment on column public.collections.description is
  'Curator''s note, written by the collection''s owner. Up to 1000 characters; null when there is none.';

commit;
