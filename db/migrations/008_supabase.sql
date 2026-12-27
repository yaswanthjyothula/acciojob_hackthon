-- Supabase only: what keeps the site going with no web server awake, and the login the site uses.
-- On your own computer, scripts/dev.ts does the same work.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Bowls on the beat for a little over a minute, committing each ball so fans hear it at once.
-- pg_cron queues the next run while this one is going, so there is no gap between runs.
create procedure krikbuzz.run_simulator(run_seconds int)
language plpgsql as $$
declare stop_at timestamptz := clock_timestamp() + make_interval(secs => run_seconds); wait numeric;
begin
  loop
    perform krikbuzz.tick('demo');
    commit;
    exit when clock_timestamp() >= stop_at;
    select extract(epoch from next_ball_at - clock_timestamp()) into wait from krikbuzz.matches where id = 'demo';
    commit;
    perform pg_sleep(least(greatest(wait, 0.02), 3));
  end loop;
end $$;

-- Asks the site to do something the database can't, with a secret that proves who is asking.
-- Only the owner of the database may call the internet from it, so this runs as the owner.
create function krikbuzz.call_site(path text, body jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare url text; secret text;
begin
  select value into url from krikbuzz.config where key = 'site_url';
  if url is null then return; end if;
  select value into secret from krikbuzz.config where key = 'hook_secret';
  perform net.http_post(url := url || '/api/internal/' || path,
    headers := jsonb_build_object('content-type', 'application/json', 'x-hook-secret', secret), body := body);
end $$;

-- A wicket sends push alerts, but only if somebody asked for them.
create function krikbuzz.wicket_hook() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from krikbuzz.push_subscriptions where match_id = new.match_id and until_fixture >= new.fixture) then
    perform krikbuzz.call_site('wicket', jsonb_build_object('matchId', new.match_id, 'seq', new.seq));
  end if;
  return null;
end $$;
create trigger wicket_push after insert on krikbuzz.balls
  for each row when (new.is_wicket) execute function krikbuzz.wicket_hook();

-- A new event goes out to webhooks at once. The timer below picks up retries. Studio sends its own test messages.
create function krikbuzz.delivery_queued() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from fresh where event <> 'test') then perform krikbuzz.call_site('deliver', '{}'); end if;
  return null;
end $$;
create trigger delivery_queued after insert on krikbuzz.deliveries
  referencing new table as fresh for each statement execute function krikbuzz.delivery_queued();

select cron.schedule('krikbuzz-simulator', '* * * * *', 'call krikbuzz.run_simulator(61)');
select cron.schedule('krikbuzz-deliver', '* * * * *',
  $$select krikbuzz.call_site('deliver', '{}')
    where exists (select 1 from krikbuzz.deliveries where state = 'waiting' and next_try <= now())$$);
select cron.schedule('krikbuzz-check', '*/5 * * * *',
  $$select krikbuzz.call_site('check', jsonb_build_object('at', krikbuzz.start_check()))$$);
select cron.schedule('krikbuzz-prune', '17 * * * *', 'select krikbuzz.prune()');
select cron.schedule('krikbuzz-prune-site', '37 * * * *', 'select krikbuzz.prune_site()');
select cron.schedule('krikbuzz-cron-log', '23 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '1 day' and command like '%krikbuzz%'$$);

revoke execute on all routines in schema krikbuzz from public;

-- A login for the website that can reach the cricket tables and nothing else in the project.
-- Whoever deploys gives it a password by hand, so none is ever written in this repository:
--   alter role krikbuzz_app login password '...';
-- Row level security keeps everybody else out of these tables. This role is the one that may pass.
create role krikbuzz_app nologin bypassrls;
grant usage on schema krikbuzz to krikbuzz_app;
grant select, insert, update, delete on all tables in schema krikbuzz to krikbuzz_app;
grant usage on all sequences in schema krikbuzz to krikbuzz_app;
grant execute on all routines in schema krikbuzz to krikbuzz_app;
alter default privileges in schema krikbuzz grant select, insert, update, delete on tables to krikbuzz_app;
alter default privileges in schema krikbuzz grant usage on sequences to krikbuzz_app;
alter default privileges in schema krikbuzz grant execute on routines to krikbuzz_app;
