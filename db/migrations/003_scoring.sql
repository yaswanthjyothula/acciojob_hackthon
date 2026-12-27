-- The laws of cricket. A scorer at the desk and the simulator both end up in record_ball(), so there is one set of
-- rules. One call is one transaction: the ball, the scorecard, the predictions and the broadcast all commit together.
--
-- `m` is always a match row. (match_id, fixture, innings) = (m.id, m.fixture, m.innings) is the innings being played.

-- Helpers -----------------------------------------------------------------------------------------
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

-- Says no. The hint becomes the status code of the API's answer.
create function krikbuzz.refuse(message text, hint text default 'invalid') returns void
language plpgsql set search_path = '' as $$
begin raise exception '%', message using errcode = 'P0001', hint = refuse.hint; end $$;

-- Tells every server instance. Postgres delivers it when the transaction commits, and never if it fails.
create function krikbuzz.announce(message text) returns void
language plpgsql volatile set search_path = '' as $$
declare n bigint;
begin
  insert into krikbuzz.announcements (event) values (message::jsonb) returning id into n;
  -- The number tells an instance that has both heard it and read it that they are the same one.
  perform pg_notify('krikbuzz', (message::jsonb || jsonb_build_object('no', n))::text);
  if n % 100 = 0 then
    delete from krikbuzz.announcements where at < clock_timestamp() - interval '5 minutes';
  end if;
end $$;

-- Something other than a ball changed, so the fans' pages fetch the match again.
create function krikbuzz.changed(m_id text) returns void
language sql volatile set search_path = '' as $$
  select krikbuzz.announce(jsonb_build_object('k', 'match', 'm', m_id)::text)
$$;

-- A ball the way the API and the live feed send it.
create function krikbuzz.ball_json(b krikbuzz.balls) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'type', b.kind, 'seq', b.seq, 'matchId', b.match_id, 'fixture', b.fixture,
    'innings', b.innings, 'over', b.over_no, 'ball', b.ball_no,
    'overText', (b.over_no - 1) || '.' || b.ball_no, 'legal', b.legal,
    'batter', jsonb_build_object('id', b.striker, 'name', b.striker_name, 'runs', b.striker_runs, 'balls', b.striker_balls),
    'nonStriker', jsonb_build_object('id', b.non_striker, 'name', b.non_striker_name),
    'bowler', jsonb_build_object('id', b.bowler, 'name', b.bowler_name, 'wickets', b.bowler_wickets, 'runs', b.bowler_runs),
    'runs', b.runs_bat + b.extras, 'runsBat', b.runs_bat, 'extras', b.extras, 'extraType', b.extra_type,
    'isWicket', b.is_wicket, 'wicketKind', b.wicket_kind, 'fielder', b.fielder_name, 'freeHit', b.free_hit,
    'out', case when b.is_wicket then
      jsonb_build_object('id', coalesce(b.out_player, b.striker), 'name', coalesce(b.out_name, b.striker_name)) end)
  || jsonb_build_object(   -- in two parts, because a function takes at most 100 arguments
    'score', jsonb_build_object('runs', b.score_runs, 'wickets', b.score_wickets,
      'legalBalls', b.score_legal, 'overs', krikbuzz.overs_text(b.score_legal),
      'runRate', case when b.score_legal > 0 then round(b.score_runs * 6.0 / b.score_legal, 2) else 0 end,
      'target', b.target),
    'batting', b.batting_short, 'bowling', b.bowling_short,
    'speed', b.speed_kph, 'length', b.length,
    'shot', jsonb_build_object('angle', b.shot_angle, 'distance', b.shot_distance),
    'overDone', b.over_done, 'inningsDone', b.innings_done,
    'aiCommentary', b.commentary, 'commentaryBy', b.commentary_source, 'bowledAt', b.bowled_at)
  || case when b.kind = 'undo' then jsonb_build_object('undoes', b.undoes) else '{}'::jsonb end
$$;

-- Who can play ------------------------------------------------------------------------------------
-- The players of one side in one match, in batting order.
create function krikbuzz.side(m_id text, team text) returns table (player_id text, spot int)
language sql stable set search_path = '' as $$
  select l.player_id, l.position from krikbuzz.lineups l where l.match_id = m_id and l.team_id = team
  union all
  select p.id, p.bat_order from krikbuzz.players p
  where p.team_id = team and p.active and not exists (select 1 from krikbuzz.lineups l where l.match_id = m_id)
$$;

-- How many legal balls one bowler may bowl.
create function krikbuzz.bowler_balls(m krikbuzz.matches) returns int
language sql immutable set search_path = '' as $$ select coalesce(m.bowler_limit, ceil(m.overs / 5.0)::int) * 6 $$;

-- Refuses a bowler who isn't fielding, who bowled the last over, or who has bowled every over allowed.
create function krikbuzz.check_bowler(m krikbuzz.matches, p text) returns void
language plpgsql set search_path = '' as $$
declare fielding text;
begin
  select bowling_team into fielding from krikbuzz.innings where (match_id, fixture, innings) = (m.id, m.fixture, m.innings);
  if not exists (select 1 from krikbuzz.side(m.id, fielding) where player_id = p) then
    perform krikbuzz.refuse('That bowler isn''t in the fielding side.');
  end if;
  if p = m.last_bowler then perform krikbuzz.refuse('Nobody can bowl two overs in a row.', 'conflict'); end if;
  if exists (select 1 from krikbuzz.bowling b
    where (b.match_id, b.fixture, b.innings, b.player_id) = (m.id, m.fixture, m.innings, p)
      and b.legal_balls >= krikbuzz.bowler_balls(m)) then
    perform krikbuzz.refuse('That bowler has bowled every over allowed.', 'conflict');
  end if;
end $$;

-- Not batted yet, or went off hurt and is able to come back.
create function krikbuzz.can_come_in(m krikbuzz.matches, team text, p text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from krikbuzz.side(m.id, team) where player_id = p)
    and not exists (select 1 from krikbuzz.batting b
      where (b.match_id, b.fixture, b.innings, b.player_id) = (m.id, m.fixture, m.innings, p)
        and b.out_kind is distinct from 'retired hurt')
$$;

-- The batter asked for, if they may come in. With nobody asked for, the next in the order, or null when all are out.
create function krikbuzz.next_batter(m krikbuzz.matches, team text, asked text) returns text
language plpgsql set search_path = '' as $$
begin
  if asked is null then
    return (select s.player_id from krikbuzz.side(m.id, team) s
      where not exists (select 1 from krikbuzz.batting b
        where (b.match_id, b.fixture, b.innings, b.player_id) = (m.id, m.fixture, m.innings, s.player_id))
      order by s.spot limit 1);
  end if;
  if not krikbuzz.can_come_in(m, team, asked) then perform krikbuzz.refuse('Choose a batter who hasn''t been in yet.'); end if;
  return asked;
end $$;

-- Puts a batter on the scorecard, or back on it if they had gone off hurt.
create function krikbuzz.send_in(m krikbuzz.matches, p text) returns void
language sql volatile set search_path = '' as $$
  insert into krikbuzz.batting (match_id, fixture, innings, player_id, position)
  values (m.id, m.fixture, m.innings, p, (select coalesce(max(b.position), 0) + 1 from krikbuzz.batting b
    where (b.match_id, b.fixture, b.innings) = (m.id, m.fixture, m.innings)))
  on conflict (match_id, fixture, innings, player_id) do update set out_kind = null, out_text = null
$$;

-- An innings, an over -----------------------------------------------------------------------------
-- Two openers walk out. Without names, the first two in the batting order do.
create function krikbuzz.start_innings(m_id text, fx int, inn int, bat text, bowl text, tgt int,
  s1 text default null, s2 text default null, first_bowler text default null) returns void
language plpgsql set search_path = '' as $$
begin
  s1 := coalesce(s1, (select player_id from krikbuzz.side(m_id, bat) order by spot limit 1));
  s2 := coalesce(s2, (select player_id from krikbuzz.side(m_id, bat) order by spot offset 1 limit 1));
  insert into krikbuzz.innings (match_id, fixture, innings, batting_team, bowling_team, target)
  values (m_id, fx, inn, bat, bowl, tgt);
  insert into krikbuzz.batting (match_id, fixture, innings, player_id, position)
  values (m_id, fx, inn, s1, 1), (m_id, fx, inn, s2, 2);
  update krikbuzz.matches set
    innings = inn, phase = 'live', over_no = 0, over_legal = 0, over_runs = 0, over_open = false, free_hit = false,
    striker = s1, non_striker = s2, bowler = first_bowler, last_bowler = null, result = null, resume = null
  where id = m_id;
end $$;

-- Writes the result if this was the second innings.
create function krikbuzz.end_innings(m_id text) returns void
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches; inn krikbuzz.innings; next_phase text := 'innings_over'; winner text; margin int; unit text; txt text;
begin
  select * into m from krikbuzz.matches where id = m_id;
  select * into inn from krikbuzz.innings where (match_id, fixture, innings) = (m_id, m.fixture, m.innings);
  if m.innings = 2 then
    next_phase := case m.mode when 'auto' then 'match_over' else 'finished' end;
    if inn.runs >= inn.target then
      winner := inn.batting_team; unit := ' wicket';
      margin := (select count(*) from krikbuzz.side(m_id, inn.batting_team)) - 1 - inn.wickets;
    else
      winner := inn.bowling_team; unit := ' run';
      margin := inn.target - 1 - inn.runs;
    end if;
    txt := case when inn.runs = inn.target - 1 then 'Match tied'
      else (select name from krikbuzz.teams where id = winner) || ' won by ' || margin || unit
        || case when margin = 1 then '' else 's' end end
      || case when m.revised_target is null then '' else ' (revised target)' end;
  end if;

  -- Overs that were never bowled can't be scored.
  update krikbuzz.predictions set status = 'void'
  where (match_id, fixture, innings) = (m_id, m.fixture, m.innings) and status = 'open';
  insert into krikbuzz.summaries (match_id, fixture, innings) values (m_id, m.fixture, m.innings) on conflict do nothing;
  update krikbuzz.innings set done = true, result = txt where (match_id, fixture, innings) = (m_id, m.fixture, m.innings);
  update krikbuzz.matches set phase = next_phase, result = txt, over_open = false where id = m_id;
  perform krikbuzz.announce(jsonb_build_object('k', 'innings', 'm', m_id, 'fixture', m.fixture, 'innings', m.innings,
    'result', txt)::text);
end $$;

-- Starts the next over, and closes it to predictions. It stays closed even if its first ball is undone.
create function krikbuzz.open_over(m krikbuzz.matches, p text) returns krikbuzz.matches
language plpgsql set search_path = '' as $$
begin
  if p is null or p = m.last_bowler then
    perform krikbuzz.refuse('Choose who bowls this over. Nobody can bowl two in a row.', 'conflict');
  end if;
  perform krikbuzz.check_bowler(m, p);
  m.bowler := p; m.over_no := m.over_no + 1; m.over_legal := 0; m.over_runs := 0; m.over_open := true;
  insert into krikbuzz.bowling (match_id, fixture, innings, player_id, position)
  values (m.id, m.fixture, m.innings, p,
    (select count(*) + 1 from krikbuzz.bowling b where (b.match_id, b.fixture, b.innings) = (m.id, m.fixture, m.innings)))
  on conflict do nothing;
  update krikbuzz.innings i set lock_over = greatest(i.lock_over, m.over_no)
  where (i.match_id, i.fixture, i.innings) = (m.id, m.fixture, m.innings);
  return m;
end $$;

-- Notes a maiden, and gives everyone who predicted this over their points.
create function krikbuzz.close_over(m krikbuzz.matches) returns krikbuzz.matches
language plpgsql set search_path = '' as $$
begin
  if m.over_legal = 6 and not exists (select 1 from krikbuzz.balls b
    where (b.match_id, b.fixture, b.innings, b.over_no) = (m.id, m.fixture, m.innings, m.over_no)
      and b.kind = 'ball' and not b.undone and (b.runs_bat > 0 or b.extra_type in ('wide', 'noball'))) then
    update krikbuzz.bowling w set maidens = w.maidens + 1
    where (w.match_id, w.fixture, w.innings, w.player_id) = (m.id, m.fixture, m.innings, m.bowler);
  end if;
  update krikbuzz.predictions p set
    status = 'scored', actual_runs = m.over_runs, points = krikbuzz.points_for(p.bucket, m.over_runs)
  where (p.match_id, p.fixture, p.innings, p.over_no) = (m.id, m.fixture, m.innings, m.over_no) and p.status = 'open';
  perform krikbuzz.announce(jsonb_build_object('k', 'over', 'm', m.id, 'fixture', m.fixture, 'innings', m.innings,
    'over', m.over_no, 'runs', m.over_runs, 'bucket', krikbuzz.bucket_of(m.over_runs))::text);
  m.last_bowler := m.bowler; m.bowler := null; m.over_open := false;
  return m;
end $$;

-- One ball ----------------------------------------------------------------------------------------
-- Refuses an outcome that can't happen in cricket.
create function krikbuzz.check_ball(o jsonb, free_hit boolean) returns void
language plpgsql set search_path = '' as $$
declare
  bat int := coalesce((o->>'bat')::int, 0); extras int := coalesce((o->>'extras')::int, 0);
  extra text := o->>'extra'; wicket text := o->>'wicket';
begin
  if bat not between 0 and 6 or extras not between 0 and 7 then
    perform krikbuzz.refuse('Those runs aren''t possible off one ball.');
  end if;
  if (extra is null) <> (extras = 0) then perform krikbuzz.refuse('Choose what kind of extra it was.'); end if;
  if extra not in ('wide', 'noball', 'bye', 'legbye') then perform krikbuzz.refuse('That kind of extra isn''t recognised.'); end if;
  if extra <> 'noball' and bat > 0 then perform krikbuzz.refuse('Runs off the bat can''t be added to a wide or byes.'); end if;
  if wicket not in ('caught', 'bowled', 'lbw', 'run out', 'stumped', 'hit wicket') then
    perform krikbuzz.refuse('That kind of wicket isn''t recognised.');
  end if;
  if wicket <> 'run out' then
    if free_hit then perform krikbuzz.refuse('It''s a free hit. The only way out is a run out.'); end if;
    if extra = 'noball' then perform krikbuzz.refuse('Off a no-ball, the only way out is a run out.'); end if;
    if extra = 'wide' and wicket not in ('stumped', 'hit wicket') then
      perform krikbuzz.refuse('Off a wide, a batter can only be run out, stumped or hit wicket.');
    end if;
    if bat > 0 then perform krikbuzz.refuse('Runs only count with a run out.'); end if;
  end if;
end $$;

-- How a wicket reads on the scorecard.
create function krikbuzz.how_out(kind text, bowler text, fielder text, same_man boolean) returns text
language sql immutable set search_path = '' as $$
  select case kind
    when 'caught' then case when same_man then 'c & b ' || bowler else 'c ' || fielder || ' b ' || bowler end
    when 'stumped' then 'st ' || fielder || ' b ' || bowler
    when 'run out' then 'run out (' || fielder || ')'
    when 'lbw' then 'lbw b ' || bowler
    when 'hit wicket' then 'hit wicket b ' || bowler
    else 'b ' || bowler end
$$;

-- Everything about the innings that a ball can change, kept so that the ball can be undone.
create function krikbuzz.innings_state(m krikbuzz.matches) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'match', to_jsonb(m),
    'innings', (select to_jsonb(i) from krikbuzz.innings i
      where (i.match_id, i.fixture, i.innings) = (m.id, m.fixture, m.innings)),
    'batting', (select coalesce(jsonb_agg(to_jsonb(b)), '[]') from krikbuzz.batting b
      where (b.match_id, b.fixture, b.innings) = (m.id, m.fixture, m.innings)),
    'bowling', (select coalesce(jsonb_agg(to_jsonb(b)), '[]') from krikbuzz.bowling b
      where (b.match_id, b.fixture, b.innings) = (m.id, m.fixture, m.innings)))
$$;

-- The one place a ball is scored. The outcome `o` may hold:
--   bat, extra, extras, wicket, out ('striker' | 'non_striker'), fielder, nextBatter,
--   bowler, length, speed, angle, distance, commentary, by (who scored it)
create function krikbuzz.record_ball(m_id text, o jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  m krikbuzz.matches; inn krikbuzz.innings; b krikbuzz.balls; before jsonb;
  bat krikbuzz.players; bwl krikbuzz.players;                -- who faced it and who bowled it
  bat_card krikbuzz.batting; bwl_card krikbuzz.bowling;      -- their lines on the scorecard, with this ball added
  r_bat int := coalesce((o->>'bat')::int, 0); ext int := coalesce((o->>'extras')::int, 0); ext_kind text := o->>'extra';
  w_kind text := o->>'wicket'; wkt boolean := o->>'wicket' is not null;
  gone text; fielder text; next_bat text;
  is_legal boolean; ran int; over_end boolean; inn_end boolean;
begin
  -- The lock puts everything that happens in this match in one line, so two balls can't share a number.
  select * into m from krikbuzz.matches where id = m_id for update;
  if not found then perform krikbuzz.refuse('There is no match with that id.', 'missing'); end if;
  if m.phase <> 'live' then perform krikbuzz.refuse('Start the innings before scoring a ball.', 'conflict'); end if;
  perform krikbuzz.check_ball(o, m.free_hit);

  if m.mode = 'manual' then before := krikbuzz.innings_state(m); end if;
  if not m.over_open then m := krikbuzz.open_over(m, coalesce(o->>'bowler', m.bowler)); end if;
  select * into inn from krikbuzz.innings where (match_id, fixture, innings) = (m_id, m.fixture, m.innings);
  select * into bat from krikbuzz.players where id = m.striker;
  select * into bwl from krikbuzz.players where id = m.bowler;

  is_legal := ext_kind is null or ext_kind in ('bye', 'legbye');
  if wkt then
    gone := case when w_kind = 'run out' and o->>'out' = 'non_striker' then m.non_striker else m.striker end;
    if w_kind in ('caught', 'stumped', 'run out') then
      select name into fielder from krikbuzz.players where id = o->>'fielder' and team_id = inn.bowling_team;
      if fielder is null then perform krikbuzz.refuse('Choose the fielder.'); end if;
    end if;
    next_bat := krikbuzz.next_batter(m, inn.batting_team, o->>'nextBatter');
    update krikbuzz.batting set out_kind = w_kind, out_text = krikbuzz.how_out(w_kind, bwl.name, fielder, o->>'fielder' = m.bowler)
    where (match_id, fixture, innings, player_id) = (m_id, m.fixture, m.innings, gone);
  end if;

  update krikbuzz.batting set
    runs = runs + r_bat, balls = balls + (ext_kind is distinct from 'wide')::int,
    fours = fours + (r_bat = 4)::int, sixes = sixes + (r_bat = 6)::int
  where (match_id, fixture, innings, player_id) = (m_id, m.fixture, m.innings, m.striker) returning * into bat_card;
  update krikbuzz.bowling set
    legal_balls = legal_balls + is_legal::int,
    -- Byes run off a no-ball are the keeper's problem, not the bowler's.
    runs = runs + r_bat + case ext_kind when 'wide' then ext when 'noball' then 1 else 0 end,
    wickets = wickets + (wkt and w_kind <> 'run out')::int,
    wides = wides + (ext_kind is not distinct from 'wide')::int,
    no_balls = no_balls + (ext_kind is not distinct from 'noball')::int
  where (match_id, fixture, innings, player_id) = (m_id, m.fixture, m.innings, m.bowler) returning * into bwl_card;
  update krikbuzz.innings set
    runs = runs + r_bat + ext, extras = extras + ext, wickets = wickets + wkt::int, legal_balls = legal_balls + is_legal::int
  where (match_id, fixture, innings) = (m_id, m.fixture, m.innings) returning * into inn;
  m.over_legal := m.over_legal + is_legal::int;
  m.over_runs := m.over_runs + r_bat + ext;
  m.last_seq := m.last_seq + 1;
  over_end := m.over_legal = 6;
  -- Over when nobody is left to come in, the overs are done, or the target is reached.
  inn_end := (wkt and next_bat is null) or inn.legal_balls >= m.overs * 6 or (inn.target is not null and inn.runs >= inn.target);

  insert into krikbuzz.balls (match_id, seq, fixture, innings, over_no, ball_no, legal,
    striker, striker_name, striker_runs, striker_balls, non_striker, non_striker_name,
    bowler, bowler_name, bowler_wickets, bowler_runs, runs_bat, extras, extra_type,
    is_wicket, wicket_kind, fielder_name, out_player, out_name, free_hit,
    score_runs, score_wickets, score_legal, target, batting_short, bowling_short,
    speed_kph, length, shot_angle, shot_distance, over_done, innings_done, commentary, commentary_source, scored_by)
  values (m_id, m.last_seq, m.fixture, m.innings, m.over_no, m.over_legal, is_legal,
    m.striker, bat.name, bat_card.runs, bat_card.balls, m.non_striker, (select name from krikbuzz.players where id = m.non_striker),
    m.bowler, bwl.name, bwl_card.wickets, bwl_card.runs, r_bat, ext, ext_kind,
    wkt, w_kind, fielder, gone, (select name from krikbuzz.players where id = gone), m.free_hit,
    inn.runs, inn.wickets, inn.legal_balls, inn.target,
    (select short from krikbuzz.teams where id = inn.batting_team), (select short from krikbuzz.teams where id = inn.bowling_team),
    (o->>'speed')::int, o->>'length', (o->>'angle')::int, (o->>'distance')::int, over_end or inn_end, inn_end,
    o->>'commentary', case when o->>'commentary' is null then 'ai' else 'scorer' end, (o->>'by')::uuid)
  returning * into b;
  if before is not null then insert into krikbuzz.ball_undo (match_id, seq, state) values (m_id, b.seq, before); end if;
  perform krikbuzz.announce(jsonb_build_object('k', 'ball', 'm', m_id, 'b', krikbuzz.ball_json(b))::text);

  if next_bat is not null and not inn_end then
    perform krikbuzz.send_in(m, next_bat);
    if gone = m.striker then m.striker := next_bat; else m.non_striker := next_bat; end if;
  end if;
  ran := r_bat + case when ext_kind in ('wide', 'noball') then ext - 1 else ext end;
  if (ran % 2 = 1) <> over_end then   -- running an odd number and changing ends cancel out
    select m.non_striker, m.striker into m.striker, m.non_striker;
  end if;
  m.free_hit := ext_kind is not distinct from 'noball' or (m.free_hit and ext_kind is not distinct from 'wide');
  if over_end or inn_end then m := krikbuzz.close_over(m); end if;

  update krikbuzz.matches set last_seq = m.last_seq, over_no = m.over_no, over_legal = m.over_legal, over_runs = m.over_runs,
    over_open = m.over_open, striker = m.striker, non_striker = m.non_striker, bowler = m.bowler, last_bowler = m.last_bowler,
    free_hit = m.free_hit, resume = null
  where id = m_id;
  if inn_end then perform krikbuzz.end_innings(m_id); end if;
  return krikbuzz.ball_json(b);
end $$;
