-- Supabase only: keeps the match running with no web server awake.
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

-- A wicket wakes the web app to send push alerts, but only if someone asked for them.
create function krikbuzz.wicket_hook() returns trigger
language plpgsql set search_path = '' as $$
declare url text; secret text;
begin
  select value into url from krikbuzz.config where key = 'site_url';
  if url is null or not exists (select 1 from krikbuzz.push_subscriptions
    where match_id = new.match_id and until_fixture >= new.fixture) then return null; end if;
  select value into secret from krikbuzz.config where key = 'hook_secret';
  perform net.http_post(url := url || '/api/internal/wicket',
    headers := jsonb_build_object('content-type', 'application/json', 'x-hook-secret', secret),
    body := jsonb_build_object('matchId', new.match_id, 'seq', new.seq));
  return null;
end $$;
create trigger wicket_push after insert on krikbuzz.balls
  for each row when (new.is_wicket) execute function krikbuzz.wicket_hook();

select cron.schedule('krikbuzz-simulator', '* * * * *', 'call krikbuzz.run_simulator(61)');
select cron.schedule('krikbuzz-prune', '17 * * * *', 'select krikbuzz.prune()');
select cron.schedule('krikbuzz-cron-log', '23 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '1 day' and command like '%krikbuzz%'$$);

revoke execute on all functions in schema krikbuzz from public;
revoke execute on procedure krikbuzz.run_simulator(int) from public;
