-- Rules for fans that must hold no matter which server instance handles the request.

-- Sliding-window rate limit. Returns 0 if allowed, or how many ms to wait.
create function krikbuzz.allow(b text, max_events int, window_ms int) returns int
language plpgsql set search_path = '' as $$
declare n int; oldest timestamptz; since timestamptz := clock_timestamp() - make_interval(secs => window_ms / 1000.0);
begin
  perform pg_advisory_xact_lock(hashtextextended(b, 0));
  delete from krikbuzz.rate_events where bucket = b and at < since;
  select count(*), min(at) into n, oldest from krikbuzz.rate_events where bucket = b;
  if n >= max_events then
    return greatest(1, ceil(extract(epoch from oldest - since) * 1000)::int);
  end if;
  insert into krikbuzz.rate_events (bucket) values (b);
  return 0;
end $$;

-- What is open for prediction right now. A break counts as "over 0 of the next innings".
create function krikbuzz.next_over(m krikbuzz.matches, out fixture int, out innings int, out started int)
language sql immutable set search_path = '' as $$
  select case when m.phase in ('match_over', 'scheduled') then m.fixture + 1 else m.fixture end,
    case m.phase when 'live' then m.innings when 'innings_over' then 2 when 'finished' then 3 else 1 end,
    case when m.phase = 'live' then m.over_no else 0 end
$$;

-- The match row is share-locked while we check and insert. A ball can't be bowled in between, so a prediction
-- is either before the over's first ball or refused.
create function krikbuzz.predict(m_id text, u uuid, inn int, ov int, guess text) returns text
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches; n record; locked int;
begin
  select * into m from krikbuzz.matches where id = m_id for share;
  if not found then return 'no_match'; end if;
  if ov < 1 or ov > m.overs then return 'invalid'; end if;
  select * into n from krikbuzz.next_over(m);
  select lock_over into locked from krikbuzz.innings where (match_id, fixture, innings) = (m_id, n.fixture, inn);
  if inn < n.innings or (inn = n.innings and ov <= n.started) or ov <= coalesce(locked, 0) then return 'locked'; end if;
  insert into krikbuzz.predictions (match_id, fixture, innings, over_no, user_id, bucket)
  values (m_id, n.fixture, inn, ov, u, guess) on conflict do nothing;
  return case when found then 'ok' else 'duplicate' end;
end $$;
