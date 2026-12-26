-- Rules that must hold no matter which server instance handles the request.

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

-- What is open for prediction right now. Breaks count as "over 0 of the next innings".
create function krikbuzz.next_over(m krikbuzz.matches, out fixture int, out innings int, out started int)
language sql immutable set search_path = '' as $$
  select case when m.phase = 'match_over' then m.fixture + 1 else m.fixture end,
    case m.phase when 'live' then m.innings when 'innings_over' then 2 else 1 end,
    case when m.phase = 'live' then m.over_no else 0 end
$$;

-- The match row is share-locked while we check and insert. A ball cannot be bowled in
-- between, so a prediction is either before the over's first ball or refused.
create function krikbuzz.predict(m_id text, u uuid, inn int, ov int, guess text) returns text
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches; n record;
begin
  select * into m from krikbuzz.matches where id = m_id for share;
  if not found then return 'no_match'; end if;
  if ov > m.overs then return 'invalid'; end if;
  select * into n from krikbuzz.next_over(m);
  if inn < n.innings or (inn = n.innings and ov <= n.started) then return 'locked'; end if;
  insert into krikbuzz.predictions (match_id, fixture, innings, over_no, user_id, bucket)
  values (m_id, n.fixture, inn, ov, u, guess) on conflict do nothing;
  return case when found then 'ok' else 'duplicate' end;
end $$;

-- Keeps the free database small. Results, points and summaries are kept for good.
create function krikbuzz.prune() returns void
language sql set search_path = '' as $$
  delete from krikbuzz.balls where bowled_at < now() - interval '36 hours';
  delete from krikbuzz.rate_events where at < now() - interval '1 hour';
  delete from krikbuzz.chat where created_at < now() - interval '7 days';
  delete from krikbuzz.batting b using krikbuzz.innings i
    where (b.match_id, b.fixture, b.innings) = (i.match_id, i.fixture, i.innings) and i.started_at < now() - interval '7 days';
  delete from krikbuzz.bowling b using krikbuzz.innings i
    where (b.match_id, b.fixture, b.innings) = (i.match_id, i.fixture, i.innings) and i.started_at < now() - interval '7 days';
  delete from krikbuzz.push_subscriptions s using krikbuzz.matches m where m.id = s.match_id and s.until_fixture < m.fixture;
$$;
