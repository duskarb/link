-- Mail the owner when someone asks for an invite. After each new invite_requests row the
-- database posts the address to /api/invite-request (a Vercel function that sends the mail
-- through Resend). The call runs in the background with pg_net, so asking for an invite never
-- waits on it or fails because of it. Nothing is sent until the two settings below exist.
begin;

create extension if not exists pg_net with schema extensions;

create table if not exists link_private.notify_settings (
  key text primary key,
  value text not null
);
revoke all on link_private.notify_settings from public, anon, authenticated;

create or replace function link_private.notify_invite_request() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_url text := (select value from link_private.notify_settings where key = 'invite_request_url');
  v_secret text := (select value from link_private.notify_settings where key = 'invite_request_secret');
begin
  if v_url is null or v_secret is null then return new; end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('email', new.email, 'created_at', new.created_at),
    headers := jsonb_build_object('content-type', 'application/json', 'x-lakuna-secret', v_secret),
    timeout_milliseconds := 8000);
  return new;
exception when others then
  return new;  -- a request is saved even if the mail cannot be queued
end;
$$;
revoke all on function link_private.notify_invite_request() from public, anon, authenticated;

drop trigger if exists invite_request_notify on public.invite_requests;
create trigger invite_request_notify after insert on public.invite_requests
  for each row execute function link_private.notify_invite_request();

commit;

-- Then, once, with the same random string you put in Vercel as INVITE_NOTIFY_SECRET:
-- insert into link_private.notify_settings(key, value) values
--   ('invite_request_url', 'https://lakuna.app/api/invite-request'),
--   ('invite_request_secret', 'paste-the-secret-here')
-- on conflict (key) do update set value = excluded.value;
