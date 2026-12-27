-- The simulator: an endless league between four invented teams. It only decides what happens. record_ball() scores it.

-- The next match of the demo. Every pair of teams takes a turn, and a coin decides who bats.
create function krikbuzz.start_fixture(m_id text) returns void
language plpgsql set search_path = '' as $$
declare
  pairs text[][] := array[['hyd', 'mum'], ['che', 'kol'], ['hyd', 'che'], ['mum', 'kol'], ['hyd', 'kol'], ['mum', 'che']];
  fx int; pair int;
begin
  update krikbuzz.matches set fixture = fixture + 1, fixture_start_seq = last_seq + 1 where id = m_id returning fixture into fx;
  pair := (fx - 1) % 6 + 1;
  if random() < 0.5 then
    perform krikbuzz.start_innings(m_id, fx, 1, pairs[pair][1], pairs[pair][2], null);
  else
    perform krikbuzz.start_innings(m_id, fx, 1, pairs[pair][2], pairs[pair][1], null);
  end if;
end $$;

-- Nobody bowls two overs in a row, or more than the limit. Whoever has overs left to burn is preferred.
create function krikbuzz.pick_bowler(m krikbuzz.matches, team text) returns text
language sql volatile set search_path = '' as $$
  select p.id
  from krikbuzz.side(m.id, team) s join krikbuzz.players p on p.id = s.player_id
  left join krikbuzz.bowling b on (b.match_id, b.fixture, b.innings, b.player_id) = (m.id, m.fixture, m.innings, p.id)
  where p.id is distinct from m.last_bowler and coalesce(b.legal_balls, 0) < krikbuzz.bowler_balls(m)
  order by p.bowl_skill > 0 desc, coalesce(b.legal_balls, 0) / 6 + random() * 1.4 - p.bowl_skill / 100.0
  limit 1
$$;

-- One believable ball for these two players at this stage of the innings.
create function krikbuzz.invent_ball(m krikbuzz.matches, inn krikbuzz.innings) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  bat krikbuzz.players; bwl krikbuzz.players; o jsonb; bat_runs int; kind text; fielder text; roll double precision := random();
  edge numeric;     -- how much better the batter is than the bowler, from -1 to 1
  attack numeric;   -- how hard they are swinging
begin
  select * into bat from krikbuzz.players where id = m.striker;
  select * into bwl from krikbuzz.players where id = m.bowler;
  edge := (bat.bat_skill - bwl.bowl_skill) / 100.0;
  attack := case when m.over_no <= m.overs * 0.3 then 1.1 when m.over_no > m.overs * 0.8 then 1.55 else 0.9 end;
  if inn.target is not null and inn.legal_balls < m.overs * 6 then   -- a chase speeds up as the rate needed climbs
    attack := attack * least(1.5, greatest(0.75, (inn.target - inn.runs) * 6.0 / (m.overs * 6 - inn.legal_balls) / 8.2));
  end if;

  -- Every kind of ball and how likely it is. One is picked at random.
  select x.ball into o from (
    select w.n, w.ball, sum(greatest(w.weight, 0.1)) over (order by w.n) as up_to, sum(greatest(w.weight, 0.1)) over () as total
    from (values
      (1, '{}'::jsonb, 33 - 12 * edge),
      (2, '{"bat": 1}', 37),
      (3, '{"bat": 2}', 7.5),
      (4, '{"bat": 3}', 0.5),
      (5, '{"bat": 4}', 11.5 * attack * (1 + edge * 0.7)),
      (6, '{"bat": 6}', 5 * attack * (1 + edge)),
      (7, '{"wicket": true}', 4.6 * (0.6 + attack * 0.4) * (1 - edge * 0.9)),
      (8, '{"extra": "wide", "extras": 1}', 3.2),
      (9, '{"extra": "noball", "extras": 1}', 0.6),
      (10, '{"extra": "bye", "extras": 1}', 0.6),
      (11, '{"extra": "legbye", "extras": 1}', 1.1)) as w (n, ball, weight)) x
  where x.up_to >= roll * x.total order by x.n limit 1;

  if o ? 'wicket' then
    roll := random();
    kind := case when m.free_hit then null   -- would have been out, so it's a dot ball
      when roll < 0.58 then 'caught' when roll < 0.78 then 'bowled' when roll < 0.90 then 'lbw'
      when roll < 0.95 or bwl.bowl_style = 'pace' then 'run out' else 'stumped' end;
    if kind = 'stumped' then
      select p.id into fielder from krikbuzz.side(m.id, inn.bowling_team) s
      join krikbuzz.players p on p.id = s.player_id where p.role = 'wk' limit 1;
    end if;
    if kind in ('caught', 'run out') or (kind = 'stumped' and fielder is null) then
      select player_id into fielder from krikbuzz.side(m.id, inn.bowling_team)
      where player_id <> m.bowler order by random() limit 1;
    end if;
    o := case when kind is null then '{}' else jsonb_build_object('wicket', kind, 'fielder', fielder) end;
  elsif o->>'extra' = 'noball' then
    o := o || jsonb_build_object('bat', (array[0, 1, 4])[1 + floor(random() * 3)::int]);
  end if;

  bat_runs := coalesce((o->>'bat')::int, 0);
  return o || jsonb_build_object(
    'distance', case
      when bat_runs = 6 then 68 + floor(random() * 34)
      when bat_runs = 4 then 64 + floor(random() * 6)
      when kind = 'caught' then 18 + floor(random() * 46)
      when o ? 'wicket' or o->>'extra' = 'wide' then 0
      when bat_runs = 0 then floor(random() * 16)
      else 20 + bat_runs * 10 + floor(random() * 14) end::int,
    'angle', floor(random() * 360)::int,
    'speed', (case when bwl.bowl_style = 'pace' then 128 + floor(random() * 22) else 80 + floor(random() * 17) end)::int,
    'length', (array['yorker', 'full', 'good length', 'good length', 'short'])[1 + floor(random() * 5)::int]);
end $$;

-- Bowls one ball. If an innings or a match has just ended, the next one opens first, so breaks take no time.
create function krikbuzz.bowl(m_id text) returns jsonb
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches; inn krikbuzz.innings;
begin
  select * into strict m from krikbuzz.matches where id = m_id for update;
  if m.phase = 'match_over' then
    perform krikbuzz.start_fixture(m_id);
  elsif m.phase = 'innings_over' and m.mode = 'auto' then
    select * into inn from krikbuzz.innings where (match_id, fixture, innings) = (m_id, m.fixture, 1);
    perform krikbuzz.start_innings(m_id, m.fixture, 2, inn.bowling_team, inn.batting_team, inn.runs + 1);
  elsif m.phase = 'finished' then
    perform krikbuzz.refuse('This match has finished.', 'conflict');
  elsif m.phase <> 'live' then
    perform krikbuzz.refuse('Start the innings before bowling a ball.', 'conflict');
  end if;

  select * into m from krikbuzz.matches where id = m_id;
  select * into inn from krikbuzz.innings where (match_id, fixture, innings) = (m_id, m.fixture, m.innings);
  if not m.over_open and (m.bowler is null or m.bowler = m.last_bowler) then
    m.bowler := krikbuzz.pick_bowler(m, inn.bowling_team);
  end if;
  return krikbuzz.record_ball(m_id, krikbuzz.invent_ball(m, inn) || jsonb_build_object('bowler', m.bowler));
end $$;

-- Bowls if a ball is due. Safe to call from many places at once: the row lock means the second caller waits,
-- sees the clock has moved on, and does nothing.
create function krikbuzz.tick(m_id text) returns boolean
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches;
begin
  select * into strict m from krikbuzz.matches where id = m_id for update;
  if m.mode <> 'auto' or clock_timestamp() < m.next_ball_at then return false; end if;
  perform krikbuzz.bowl(m_id);
  -- Keep a steady beat, but never bowl a burst to make up for downtime.
  update krikbuzz.matches set next_ball_at = greatest(
    next_ball_at + make_interval(secs => ball_interval_ms / 1000.0),
    clock_timestamp() + make_interval(secs => ball_interval_ms / 2000.0)) where id = m_id;
  return true;
end $$;
