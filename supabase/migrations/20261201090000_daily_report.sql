-- Mail the owner a short summary every morning at 9:00 Seoul time (00:00 UTC): members, who
-- shared, links, collections and invite requests waiting. pg_cron runs link_private.send_daily_report(),
-- which posts the numbers to /api/daily-report with pg_net, the same way invite requests are mailed.
-- It reuses link_private.notify_settings (the invite_request_url's site and secret), so nothing new is needed.
begin;

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create or replace function link_private.daily_stats() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'members',         (select count(*) from public.profiles),
    'members_24h',     (select count(*) from public.profiles where created_at > now() - interval '24 hours'),
    'new_handles',     coalesce((select jsonb_agg(handle order by created_at) from public.profiles where created_at > now() - interval '24 hours'), '[]'::jsonb),
    'sharers_24h',     (select count(distinct user_id) from public.link_shares where shared_at > now() - interval '24 hours'),
    'sharers_7d',      (select count(distinct user_id) from public.link_shares where shared_at > now() - interval '7 days'),
    'shares',          (select count(*) from public.link_shares),
    'shares_24h',      (select count(*) from public.link_shares where shared_at > now() - interval '24 hours'),
    'collections',     (select count(*) from public.collections),
    'collections_24h', (select count(*) from public.collections where created_at > now() - interval '24 hours'),
    'invite_requests', (select count(*) from public.invite_requests));
$$;
revoke all on function link_private.daily_stats() from public, anon, authenticated;

create or replace function link_private.send_daily_report() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text := (select replace(value, '/api/invite-request', '/api/daily-report') from link_private.notify_settings where key = 'invite_request_url');
  v_secret text := (select value from link_private.notify_settings where key = 'invite_request_secret');
begin
  if v_url is null or v_secret is null then return; end if;
  perform net.http_post(
    url := v_url,
    body := link_private.daily_stats(),
    headers := jsonb_build_object('content-type', 'application/json', 'x-lakuna-secret', v_secret),
    timeout_milliseconds := 8000);
end;
$$;
revoke all on function link_private.send_daily_report() from public, anon, authenticated;

select cron.unschedule('lakuna-daily-report') where exists (select 1 from cron.job where jobname = 'lakuna-daily-report');
select cron.schedule('lakuna-daily-report', '0 0 * * *', 'select link_private.send_daily_report()');

commit;

-- Numbers right now, any time:  select link_private.daily_stats();
-- Send today's mail right now:   select link_private.send_daily_report();
-- Stop the daily mail:           select cron.unschedule('lakuna-daily-report');
