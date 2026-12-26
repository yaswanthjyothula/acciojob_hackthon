-- The cricket engine. One call to bowl() is one delivery and one transaction:
-- the ball, the scorecard, the prediction scoring and the broadcast all commit together.

create function krikbuzz.overs_text(legal int) returns text
language sql immutable set search_path = '' as $$
  select (legal / 6)::text || '.' || (legal % 6)::text
$$;

create function krikbuzz.bucket_of(runs int) returns text
language sql immutable set search_path = '' as $$
  select case when runs <= 5 then '0-5' when runs <= 10 then '6-10' else '11+' end
$$;

-- 10 for the right bucket, 3 for the one next to it, 0 for two away.
create function krikbuzz.points_for(guess text, runs int) returns int
language sql immutable set search_path = '' as $$
  select case abs(array_position(array['0-5', '6-10', '11+'], guess)
                - array_position(array['0-5', '6-10', '11+'], krikbuzz.bucket_of(runs)))
    when 0 then 10 when 1 then 3 else 0 end
$$;

create function krikbuzz.ball_json(b krikbuzz.balls) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'type', 'ball', 'seq', b.seq, 'matchId', b.match_id, 'fixture', b.fixture,
    'innings', b.innings, 'over', b.over_no, 'ball', b.ball_no,
    'overText', (b.over_no - 1) || '.' || b.ball_no, 'legal', b.legal,
    'batter', jsonb_build_object('id', b.striker, 'name', b.striker_name, 'runs', b.striker_runs, 'balls', b.striker_balls),
    'nonStriker', jsonb_build_object('id', b.non_striker, 'name', b.non_striker_name),
    'bowler', jsonb_build_object('id', b.bowler, 'name', b.bowler_name, 'wickets', b.bowler_wickets, 'runs', b.bowler_runs),
    'runs', b.runs_bat + b.extras, 'runsBat', b.runs_bat, 'extras', b.extras, 'extraType', b.extra_type,
    'isWicket', b.is_wicket, 'wicketKind', b.wicket_kind, 'fielder', b.fielder_name)
  || jsonb_build_object(
    'score', jsonb_build_object('runs', b.score_runs, 'wickets', b.score_wickets,
      'legalBalls', b.score_legal, 'overs', krikbuzz.overs_text(b.score_legal),
      'runRate', case when b.score_legal > 0 then round(b.score_runs * 6.0 / b.score_legal, 2) else 0 end,
      'target', b.target),
    'batting', b.batting_short, 'bowling', b.bowling_short,
    'speed', b.speed_kph, 'length', b.length,
    'shot', jsonb_build_object('angle', b.shot_angle, 'distance', b.shot_distance),
    'overDone', b.over_done, 'inningsDone', b.innings_done,
    'aiCommentary', b.commentary, 'bowledAt', b.bowled_at)
$$;

create function krikbuzz.start_innings(m_id text, fx int, inn int, bat text, bowl text, tgt int) returns void
language plpgsql set search_path = '' as $$
begin
  insert into krikbuzz.innings (match_id, fixture, innings, batting_team, bowling_team, target)
  values (m_id, fx, inn, bat, bowl, tgt);
  insert into krikbuzz.batting (match_id, fixture, innings, player_id, position)
  select m_id, fx, inn, id, bat_order from krikbuzz.players where team_id = bat and bat_order <= 2;
  update krikbuzz.matches set
    innings = inn, phase = 'live', over_no = 0, over_legal = 0, over_runs = 0, over_open = false,
    striker = (select id from krikbuzz.players where team_id = bat and bat_order = 1),
    non_striker = (select id from krikbuzz.players where team_id = bat and bat_order = 2),
    bowler = null, last_bowler = null, result = null
  where id = m_id;
end $$;

create function krikbuzz.start_fixture(m_id text) returns void
language plpgsql set search_path = '' as $$
declare
  pairs text[] := array['hyd', 'mum', 'che', 'kol', 'hyd', 'che', 'mum', 'kol', 'hyd', 'kol', 'mum', 'che'];
  fx int; i int; home text; away text;
begin
  update krikbuzz.matches set fixture = fixture + 1, fixture_start_seq = last_seq + 1
  where id = m_id returning fixture into fx;
  i := ((fx - 1) % 6) * 2;
  home := pairs[i + 1]; away := pairs[i + 2];
  if random() < 0.5 then
    perform krikbuzz.start_innings(m_id, fx, 1, home, away, null);
  else
    perform krikbuzz.start_innings(m_id, fx, 1, away, home, null);
  end if;
end $$;

create function krikbuzz.pick_bowler(m krikbuzz.matches, team text) returns text
language sql volatile set search_path = '' as $$
  -- Nobody bowls two overs in a row, or more than a fifth of the innings.
  -- Whoever has overs left to burn is preferred, so the attack never runs out.
  select p.id
  from krikbuzz.players p
  left join krikbuzz.bowling b on b.match_id = m.id and b.fixture = m.fixture
    and b.innings = m.innings and b.player_id = p.id
  where p.team_id = team and p.bowl_skill > 0
    and p.id is distinct from m.last_bowler
    and coalesce(b.legal_balls, 0) < greatest(m.overs / 5, 1) * 6
  order by coalesce(b.legal_balls, 0) / 6 + random() * 1.4 - p.bowl_skill / 100.0
  limit 1
$$;

-- Bowls one delivery. The caller must already hold the lock on the match row.
create function krikbuzz.bowl(m_id text) returns jsonb
language plpgsql set search_path = '' as $$
declare
  m krikbuzz.matches; inn krikbuzz.innings; bat krikbuzz.players; bwl krikbuzz.players;
  st krikbuzz.batting; bf krikbuzz.bowling; b krikbuzz.balls;
  edge numeric; attack numeric; w numeric[]; pick numeric; total numeric := 0; k int := 0;
  r_bat int := 0; ext int := 0; ext_kind text; wkt boolean := false; w_kind text; fld text;
  is_legal boolean; ran int; crossed boolean := false; next_bat text; dist int; roll numeric;
  over_end boolean; inn_end boolean; txt text; winner text;
begin
  select * into strict m from krikbuzz.matches where id = m_id for update;

  -- Breaks take no time: the next ball always opens the next innings or match.
  if m.phase = 'match_over' then
    perform krikbuzz.start_fixture(m_id);
    select * into m from krikbuzz.matches where id = m_id;
  elsif m.phase = 'innings_over' then
    select * into inn from krikbuzz.innings where match_id = m_id and fixture = m.fixture and innings = 1;
    perform krikbuzz.start_innings(m_id, m.fixture, 2, inn.bowling_team, inn.batting_team, inn.runs + 1);
    select * into m from krikbuzz.matches where id = m_id;
  end if;
  select * into inn from krikbuzz.innings
  where match_id = m_id and fixture = m.fixture and innings = m.innings;

  if not m.over_open then
    m.over_no := m.over_no + 1; m.over_legal := 0; m.over_runs := 0; m.over_open := true;
    m.bowler := krikbuzz.pick_bowler(m, inn.bowling_team);
    insert into krikbuzz.bowling (match_id, fixture, innings, player_id, position)
    values (m_id, m.fixture, m.innings, m.bowler,
      (select count(*) + 1 from krikbuzz.bowling where match_id = m_id and fixture = m.fixture and innings = m.innings))
    on conflict do nothing;
  end if;

  select * into bat from krikbuzz.players where id = m.striker;
  select * into bwl from krikbuzz.players where id = m.bowler;
  edge := (bat.bat_skill - bwl.bowl_skill) / 100.0;
  attack := case when m.over_no <= m.overs * 0.3 then 1.1 when m.over_no > m.overs * 0.8 then 1.55 else 0.9 end;
  if inn.target is not null and inn.legal_balls < m.overs * 6 then
    attack := attack * least(1.5, greatest(0.75,
      (inn.target - inn.runs) * 6.0 / (m.overs * 6 - inn.legal_balls) / 8.2));
  end if;

  -- weights: dot, 1, 2, 3, 4, 6, wicket, wide, no-ball, bye, leg-bye
  w := array[
    33 - 12 * edge, 37, 7.5, 0.5,
    11.5 * attack * (1 + edge * 0.7), 5 * attack * (1 + edge), 4.6 * (0.6 + attack * 0.4) * (1 - edge * 0.9),
    3.2, 0.6, 0.6, 1.1];
  select sum(greatest(x, 0.1)) into total from unnest(w) x;
  pick := random() * total;
  -- Not a FOR loop: that would declare its own k and leave this one at zero.
  while k < 11 and pick > 0 loop
    k := k + 1;
    pick := pick - greatest(w[k], 0.1);
  end loop;
  k := greatest(k, 1);

  case k
    when 1 then r_bat := 0;
    when 2 then r_bat := 1;
    when 3 then r_bat := 2;
    when 4 then r_bat := 3;
    when 5 then r_bat := 4;
    when 6 then r_bat := 6;
    when 7 then
      wkt := true; roll := random();
      w_kind := case
        when roll < 0.58 then 'caught'
        when roll < 0.78 then 'bowled'
        when roll < 0.90 then 'lbw'
        when roll < 0.95 or bwl.bowl_style = 'pace' then 'run out'
        else 'stumped' end;
      if w_kind = 'stumped' then
        select name into fld from krikbuzz.players where team_id = inn.bowling_team and role = 'wk';
      elsif w_kind in ('caught', 'run out') then
        select name into fld from krikbuzz.players
        where team_id = inn.bowling_team and id <> m.bowler order by random() limit 1;
      end if;
    when 8 then ext := 1; ext_kind := 'wide';
    when 9 then ext := 1; ext_kind := 'noball'; r_bat := (array[0, 1, 4])[1 + floor(random() * 3)::int];
    when 10 then ext := 1; ext_kind := 'bye';
    else ext := 1; ext_kind := 'legbye';
  end case;

  is_legal := ext_kind is null or ext_kind in ('bye', 'legbye');
  ran := case when ext_kind in ('bye', 'legbye') then ext when r_bat in (1, 3) then r_bat else 0 end;
  dist := case
    when r_bat = 6 then 68 + floor(random() * 34)::int
    when r_bat = 4 then 64 + floor(random() * 6)::int
    when w_kind = 'caught' then 18 + floor(random() * 46)::int
    when wkt or ext_kind = 'wide' then 0
    when r_bat = 0 then floor(random() * 16)::int
    else 20 + r_bat * 10 + floor(random() * 14)::int end;

  update krikbuzz.batting set
    runs = runs + r_bat,
    balls = balls + case when ext_kind is distinct from 'wide' then 1 else 0 end,
    fours = fours + case when r_bat = 4 then 1 else 0 end,
    sixes = sixes + case when r_bat = 6 then 1 else 0 end,
    out_kind = w_kind,
    out_text = case w_kind
      when 'caught' then 'c ' || fld || ' b ' || bwl.name
      when 'bowled' then 'b ' || bwl.name
      when 'lbw' then 'lbw b ' || bwl.name
      when 'stumped' then 'st ' || fld || ' b ' || bwl.name
      when 'run out' then 'run out (' || fld || ')' end
  where match_id = m_id and fixture = m.fixture and innings = m.innings and player_id = m.striker
  returning * into st;

  update krikbuzz.bowling set
    legal_balls = legal_balls + is_legal::int,
    runs = runs + r_bat + case when ext_kind in ('wide', 'noball') then ext else 0 end,
    wickets = wickets + (wkt and w_kind <> 'run out')::int,
    wides = wides + (ext_kind is not distinct from 'wide')::int,
    no_balls = no_balls + (ext_kind is not distinct from 'noball')::int
  where match_id = m_id and fixture = m.fixture and innings = m.innings and player_id = m.bowler
  returning * into bf;

  inn.runs := inn.runs + r_bat + ext;
  inn.extras := inn.extras + ext;
  inn.wickets := inn.wickets + wkt::int;
  inn.legal_balls := inn.legal_balls + is_legal::int;
  m.over_legal := m.over_legal + is_legal::int;
  m.over_runs := m.over_runs + r_bat + ext;
  m.last_seq := m.last_seq + 1;
  over_end := m.over_legal = 6;
  inn_end := inn.wickets = 10 or inn.legal_balls = m.overs * 6
    or (inn.target is not null and inn.runs >= inn.target);

  insert into krikbuzz.balls (match_id, seq, fixture, innings, over_no, ball_no, legal,
    striker, striker_name, striker_runs, striker_balls, non_striker, non_striker_name,
    bowler, bowler_name, bowler_wickets, bowler_runs, runs_bat, extras, extra_type,
    is_wicket, wicket_kind, fielder_name, score_runs, score_wickets, score_legal, target,
    batting_short, bowling_short, speed_kph, length, shot_angle, shot_distance, over_done, innings_done)
  values (m_id, m.last_seq, m.fixture, m.innings, m.over_no, m.over_legal, is_legal,
    m.striker, bat.name, st.runs, st.balls, m.non_striker,
    (select name from krikbuzz.players where id = m.non_striker),
    m.bowler, bwl.name, bf.wickets, bf.runs, r_bat, ext, ext_kind,
    wkt, w_kind, fld, inn.runs, inn.wickets, inn.legal_balls, inn.target,
    (select short from krikbuzz.teams where id = inn.batting_team),
    (select short from krikbuzz.teams where id = inn.bowling_team),
    case when bwl.bowl_style = 'pace' then 128 + floor(random() * 22)::int else 80 + floor(random() * 17)::int end,
    (array['yorker', 'full', 'good length', 'good length', 'short'])[1 + floor(random() * 5)::int],
    floor(random() * 360)::int, dist, over_end or inn_end, inn_end)
  returning * into b;

  if ran % 2 = 1 then crossed := true; end if;
  if wkt and inn.wickets < 10 then
    select id into next_bat from krikbuzz.players where team_id = inn.batting_team and bat_order = inn.wickets + 2;
    insert into krikbuzz.batting (match_id, fixture, innings, player_id, position)
    values (m_id, m.fixture, m.innings, next_bat, inn.wickets + 2);
    m.striker := next_bat;
  end if;
  if crossed <> over_end then   -- running an odd number and changing ends cancel out
    next_bat := m.striker; m.striker := m.non_striker; m.non_striker := next_bat;
  end if;

  perform pg_notify('krikbuzz', jsonb_build_object('k', 'ball', 'm', m_id, 'b', krikbuzz.ball_json(b))::text);

  if over_end or inn_end then
    m.last_bowler := m.bowler; m.over_open := false;
    update krikbuzz.predictions p set
      status = 'scored', actual_runs = m.over_runs, points = krikbuzz.points_for(p.bucket, m.over_runs)
    where p.match_id = m_id and p.fixture = m.fixture and p.innings = m.innings
      and p.over_no = m.over_no and p.status = 'open';
    perform pg_notify('krikbuzz', jsonb_build_object('k', 'over', 'm', m_id, 'fixture', m.fixture,
      'innings', m.innings, 'over', m.over_no, 'runs', m.over_runs,
      'bucket', krikbuzz.bucket_of(m.over_runs))::text);
  end if;

  if inn_end then
    -- Overs that were never bowled cannot be scored.
    update krikbuzz.predictions set status = 'void'
    where match_id = m_id and fixture = m.fixture and innings = m.innings and status = 'open';
    insert into krikbuzz.summaries (match_id, fixture, innings) values (m_id, m.fixture, m.innings)
    on conflict do nothing;
    if m.innings = 1 then
      m.phase := 'innings_over';
    else
      m.phase := 'match_over';
      if inn.runs >= inn.target then
        select name into winner from krikbuzz.teams where id = inn.batting_team;
        txt := winner || ' won by ' || (10 - inn.wickets) || case when inn.wickets = 9 then ' wicket' else ' wickets' end;
      elsif inn.runs = inn.target - 1 then
        txt := 'Match tied';
      else
        select name into winner from krikbuzz.teams where id = inn.bowling_team;
        txt := winner || ' won by ' || (inn.target - 1 - inn.runs)
          || case when inn.target - 1 - inn.runs = 1 then ' run' else ' runs' end;
      end if;
      m.result := txt;
    end if;
    perform pg_notify('krikbuzz', jsonb_build_object('k', 'innings', 'm', m_id, 'fixture', m.fixture,
      'innings', m.innings, 'result', txt)::text);
  end if;

  update krikbuzz.innings set runs = inn.runs, wickets = inn.wickets, legal_balls = inn.legal_balls,
    extras = inn.extras, done = inn_end, result = txt
  where match_id = m_id and fixture = m.fixture and innings = m.innings;
  update krikbuzz.matches set last_seq = m.last_seq, phase = m.phase, over_no = m.over_no,
    over_legal = m.over_legal, over_runs = m.over_runs, over_open = m.over_open, striker = m.striker,
    non_striker = m.non_striker, bowler = m.bowler, last_bowler = m.last_bowler, result = m.result
  where id = m_id;
  return krikbuzz.ball_json(b);
end $$;

-- Bowls if a ball is due. Safe to call from many places at once: the row lock means
-- the second caller waits, sees the clock has moved on, and does nothing.
create function krikbuzz.tick(m_id text) returns boolean
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches;
begin
  select * into strict m from krikbuzz.matches where id = m_id for update;
  if clock_timestamp() < m.next_ball_at then return false; end if;
  perform krikbuzz.bowl(m_id);
  -- Keep a steady beat, but never bowl a burst to make up for downtime.
  update krikbuzz.matches set next_ball_at = greatest(
    next_ball_at + make_interval(secs => ball_interval_ms / 1000.0),
    clock_timestamp() + make_interval(secs => ball_interval_ms / 2000.0)) where id = m_id;
  return true;
end $$;
