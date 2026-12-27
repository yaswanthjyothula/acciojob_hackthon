-- Webhooks, status checks, deleting for good, and tidying up.

-- An event is queued in the same transaction as the ball that caused it, so it can't be lost.
create function krikbuzz.queue_event(m_id text, what text, at_seq bigint) returns void
language sql set search_path = '' as $$
  insert into krikbuzz.deliveries (hook_id, event, match_id, seq)
  select h.id, what, m_id, at_seq from krikbuzz.hooks h join krikbuzz.matches m on m.id = m_id
  where m.mode = 'manual' and what = any (h.events) and (h.match_id = m_id or (h.match_id is null and h.user_id = m.created_by));
$$;

create function krikbuzz.ball_event() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.is_wicket then perform krikbuzz.queue_event(new.match_id, 'wicket', new.seq); end if;
  if new.over_done then perform krikbuzz.queue_event(new.match_id, 'over', new.seq); end if;
  return null;
end $$;
create trigger ball_event after insert on krikbuzz.balls
  for each row when (new.kind = 'ball' and (new.is_wicket or new.over_done)) execute function krikbuzz.ball_event();

create function krikbuzz.phase_event() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform krikbuzz.queue_event(new.id, case new.phase when 'finished' then 'result' else 'innings' end, new.last_seq);
  return null;
end $$;
create trigger phase_event after update of phase on krikbuzz.matches
  for each row when (new.mode = 'manual' and old.phase is distinct from new.phase and new.phase in ('innings_over', 'finished'))
  execute function krikbuzz.phase_event();

-- Starts a check of the whole site. Anything the database can see for itself is written now.
create function krikbuzz.start_check() returns timestamptz
language sql set search_path = '' as $$
  insert into krikbuzz.checks (feed)
  values (exists (select 1 from krikbuzz.balls where match_id = 'demo' and bowled_at > clock_timestamp() - interval '6 seconds'))
  returning at;
$$;

-- Takes teams off the list. One that no match needs goes completely, with its players.
create function krikbuzz.drop_teams(ids text[]) returns void
language plpgsql volatile set search_path = '' as $$
declare unused text[];
begin
  select coalesce(array_agg(t.id), '{}') into unused from krikbuzz.teams t
  where t.id = any (ids) and not t.built_in
    and not exists (select 1 from krikbuzz.matches m where t.id in (m.home_team, m.away_team));
  delete from krikbuzz.players where team_id = any (unused);
  delete from krikbuzz.teams where id = any (unused);
  update krikbuzz.teams set retired = true where id = any (ids) and not built_in;
end $$;

-- A match with every ball, message, call and question in it. The demo can't be deleted.
create function krikbuzz.erase_matches(ids text[]) returns void
language plpgsql volatile set search_path = '' as $$
declare gone text[]; t text;
begin
  select coalesce(array_agg(id), '{}') into gone from krikbuzz.matches where id = any (ids) and mode = 'manual';
  foreach t in array array['batting', 'bowling', 'summaries', 'ball_undo', 'balls', 'innings', 'predictions', 'chat',
    'chat_blocked', 'ask_log', 'push_subscriptions', 'deliveries', 'audit'] loop
    execute format('delete from krikbuzz.%I where match_id = any ($1)', t) using gone;
  end loop;
  delete from krikbuzz.matches where id = any (gone);
  -- A team its maker had deleted was only waiting for this.
  perform krikbuzz.drop_teams(array(select id from krikbuzz.teams where retired));
end $$;

-- Somebody leaves, and what they made goes with them. A match on the public page that has begun stays, without their name.
create function krikbuzz.forget(who uuid) returns void
language plpgsql volatile set search_path = '' as $$
declare address text;
begin
  select email into address from krikbuzz.users where id = who;
  perform krikbuzz.erase_matches(array(
    select id from krikbuzz.matches where created_by = who and (listing <> 'public' or practice or phase = 'scheduled')));
  perform krikbuzz.drop_teams(array(select id from krikbuzz.teams where created_by = who));
  update krikbuzz.audit set user_name = 'Deleted account' where user_id = who;
  -- These two are kept by email, because people without an account use them as well.
  delete from krikbuzz.requests where email = address;
  delete from krikbuzz.email_choices where email = address;
  delete from krikbuzz.users where id = who;
end $$;

-- Keeps the free database small. Matches scored by a person are kept for good. Only the endless demo is trimmed.
create function krikbuzz.prune() returns void
language sql set search_path = '' as $$
  delete from krikbuzz.balls b using krikbuzz.matches m
    where m.id = b.match_id and m.mode = 'auto' and b.bowled_at < now() - interval '36 hours';
  delete from krikbuzz.rate_events where at < now() - interval '1 hour';
  delete from krikbuzz.chat where created_at < now() - interval '7 days';
  delete from krikbuzz.chat_blocked where at < now() - interval '7 days';
  delete from krikbuzz.ask_log where at < now() - interval '14 days';
  delete from krikbuzz.ai_stats where hour < now() - interval '14 days';
  delete from krikbuzz.audit where at < now() - interval '90 days';
  delete from krikbuzz.desk_actions where at < now() - interval '3 days';
  delete from krikbuzz.ball_undo u using krikbuzz.balls b
    where b.match_id = u.match_id and b.seq = u.seq and b.bowled_at < now() - interval '3 days';
  delete from krikbuzz.presence where at < now() - interval '1 hour';
  -- Practice matches, and matches made with a public test login, are tidied away after two days.
  update krikbuzz.matches m set archived = true
    where m.mode = 'manual' and not m.archived and m.created_at < now() - interval '2 days'
    and (m.practice or exists (select 1 from krikbuzz.users u where u.id = m.created_by and u.shared));
  delete from krikbuzz.batting b using krikbuzz.innings i, krikbuzz.matches m
    where m.id = i.match_id and m.mode = 'auto' and (b.match_id, b.fixture, b.innings) = (i.match_id, i.fixture, i.innings)
      and i.started_at < now() - interval '7 days';
  delete from krikbuzz.bowling b using krikbuzz.innings i, krikbuzz.matches m
    where m.id = i.match_id and m.mode = 'auto' and (b.match_id, b.fixture, b.innings) = (i.match_id, i.fixture, i.innings)
      and i.started_at < now() - interval '7 days';
  delete from krikbuzz.push_subscriptions s using krikbuzz.matches m where m.id = s.match_id and s.until_fixture < m.fixture;
$$;

create function krikbuzz.prune_site() returns void
language sql set search_path = '' as $$
  delete from krikbuzz.deliveries where at < now() - interval '14 days';
  delete from krikbuzz.checks where at < now() - interval '90 days';
  delete from krikbuzz.requests where at < now() - interval '180 days';
  -- Anyone can use the public test logins, so what they connect is cleared after two days.
  delete from krikbuzz.hooks h using krikbuzz.users u
    where u.id = h.user_id and u.shared and h.created_at < now() - interval '2 days';
  delete from krikbuzz.api_keys k using krikbuzz.users u
    where u.id = k.user_id and u.shared and k.created_at < now() - interval '2 days';
$$;

revoke execute on all routines in schema krikbuzz from public;
