-- Supabase only: the timers behind the status page and webhooks. scripts/dev.ts does the same on your own computer.
create function krikbuzz.call_site(path text, body jsonb) returns void
language plpgsql set search_path = '' as $$
declare url text; secret text;
begin
  select value into url from krikbuzz.config where key = 'site_url';
  if url is null then return; end if;
  select value into secret from krikbuzz.config where key = 'hook_secret';
  perform net.http_post(url := url || '/api/internal/' || path,
    headers := jsonb_build_object('content-type', 'application/json', 'x-hook-secret', secret), body := body);
end $$;

-- A new event goes out at once. The timer below picks up retries. Studio sends its own test messages.
create function krikbuzz.delivery_queued() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from fresh where event <> 'test') then perform krikbuzz.call_site('deliver', '{}'); end if;
  return null;
end $$;
create trigger delivery_queued after insert on krikbuzz.deliveries
  referencing new table as fresh for each statement execute function krikbuzz.delivery_queued();

select cron.schedule('krikbuzz-deliver', '* * * * *',
  $$select krikbuzz.call_site('deliver', '{}') where exists (select 1 from krikbuzz.deliveries where state = 'waiting' and next_try <= now())$$);
select cron.schedule('krikbuzz-check', '*/5 * * * *', $$select krikbuzz.call_site('check', jsonb_build_object('at', krikbuzz.start_check()))$$);
select cron.schedule('krikbuzz-prune-site', '37 * * * *', 'select krikbuzz.prune_site()');

revoke execute on all functions in schema krikbuzz from public;
