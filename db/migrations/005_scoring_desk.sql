-- What a scorer can do in Studio. Every press goes through act(), at the end of this file.

-- Locks a match that a person scores.
create function krikbuzz.desk(m_id text) returns krikbuzz.matches
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches;
begin
  select * into m from krikbuzz.matches where id = m_id for update;
  if not found then perform krikbuzz.refuse('There is no match with that id.', 'missing'); end if;
  if m.mode <> 'manual' then
    perform krikbuzz.refuse('The simulator scores this match. Create your own to score by hand.', 'conflict');
  end if;
  return m;
end $$;

create function krikbuzz.set_toss(m_id text, winner text, choice text) returns void
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches;
begin
  m := krikbuzz.desk(m_id);
  if m.phase <> 'scheduled' then perform krikbuzz.refuse('The match has already started.', 'conflict'); end if;
  if winner is null or winner not in (m.home_team, m.away_team) or choice is null or choice not in ('bat', 'bowl') then
    perform krikbuzz.refuse('Choose who won the toss, and whether they bat or bowl.');
  end if;
  update krikbuzz.matches set toss_winner = winner, toss_choice = choice where id = m_id;
end $$;

-- The toss decides who bats first. After the break, the other side does.
create function krikbuzz.open_innings(m_id text, s1 text, s2 text, first_bowler text) returns void
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches; prev krikbuzz.innings; bat text; fld text; inn int := 1; tgt int;
begin
  m := krikbuzz.desk(m_id);
  if m.phase = 'scheduled' then
    if m.toss_winner is null then perform krikbuzz.refuse('Record the toss first.', 'conflict'); end if;
    bat := case when (m.toss_choice = 'bat') = (m.toss_winner = m.home_team) then m.home_team else m.away_team end;
    fld := case when bat = m.home_team then m.away_team else m.home_team end;
  elsif m.phase = 'innings_over' then
    select * into prev from krikbuzz.innings where (match_id, fixture, innings) = (m_id, m.fixture, 1);
    bat := prev.bowling_team; fld := prev.batting_team; inn := 2; tgt := coalesce(m.revised_target, prev.runs + 1);
  else
    perform krikbuzz.refuse('This innings has already started.', 'conflict');
  end if;
  if s1 is null or s2 is null or s1 = s2 or (select count(*) from krikbuzz.side(m_id, bat) where player_id in (s1, s2)) <> 2 then
    perform krikbuzz.refuse('Choose two different openers from the batting side.');
  end if;
  if not exists (select 1 from krikbuzz.side(m_id, fld) where player_id = first_bowler) then
    perform krikbuzz.refuse('Choose an opening bowler from the fielding side.');
  end if;
  if inn = 1 then
    update krikbuzz.matches set fixture = 1, fixture_start_seq = last_seq + 1 where id = m_id;
    m.fixture := 1;
  end if;
  perform krikbuzz.start_innings(m_id, m.fixture, inn, bat, fld, tgt, s1, s2, first_bowler);
end $$;

create function krikbuzz.set_bowler(m_id text, p text) returns void
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches;
begin
  m := krikbuzz.desk(m_id);
  if m.phase <> 'live' or m.over_open then
    perform krikbuzz.refuse('You can change the bowler when the over ends.', 'conflict');
  end if;
  perform krikbuzz.check_bowler(m, p);
  update krikbuzz.matches set bowler = p where id = m_id;
end $$;

create function krikbuzz.swap_strike(m_id text) returns void
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches;
begin
  m := krikbuzz.desk(m_id);
  if m.phase <> 'live' then perform krikbuzz.refuse('Nobody is batting right now.', 'conflict'); end if;
  update krikbuzz.matches set striker = m.non_striker, non_striker = m.striker where id = m_id;
end $$;

-- A batter leaves without being out: hurt, or put in by mistake before facing a ball.
create function krikbuzz.change_batter(m_id text, off text, on_ text, mistake boolean) returns void
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches; inn krikbuzz.innings; b krikbuzz.batting;
begin
  m := krikbuzz.desk(m_id);
  if m.phase <> 'live' or off is null or off not in (m.striker, m.non_striker) then
    perform krikbuzz.refuse('That batter isn''t at the crease.', 'conflict');
  end if;
  select * into inn from krikbuzz.innings where (match_id, fixture, innings) = (m_id, m.fixture, m.innings);
  if on_ is null or not krikbuzz.can_come_in(m, inn.batting_team, on_) then
    perform krikbuzz.refuse('Choose a batter who hasn''t been in yet.');
  end if;
  select * into b from krikbuzz.batting where (match_id, fixture, innings, player_id) = (m_id, m.fixture, m.innings, off);
  if mistake then
    if b.balls > 0 or b.runs > 0 then
      perform krikbuzz.refuse('They have already faced a ball. Undo back to the start of their innings first.', 'conflict');
    end if;
    delete from krikbuzz.batting where (match_id, fixture, innings, player_id) = (m_id, m.fixture, m.innings, off);
  else
    update krikbuzz.batting set out_kind = 'retired hurt', out_text = 'retired hurt'
    where (match_id, fixture, innings, player_id) = (m_id, m.fixture, m.innings, off);
  end if;
  perform krikbuzz.send_in(m, on_);
  update krikbuzz.matches set striker = case when striker = off then on_ else striker end,
    non_striker = case when non_striker = off then on_ else non_striker end where id = m_id;
end $$;

-- Rain, a declaration, or nobody left to bat.
create function krikbuzz.close_innings(m_id text) returns void
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches;
begin
  m := krikbuzz.desk(m_id);
  if m.phase <> 'live' then perform krikbuzz.refuse('There is no innings to end.', 'conflict'); end if;
  if m.over_no = 0 then perform krikbuzz.refuse('No ball has been bowled. Abandon the match instead.', 'conflict'); end if;
  update krikbuzz.matches set resume = jsonb_build_object('phase', m.phase, 'over_open', m.over_open) where id = m_id;
  perform krikbuzz.end_innings(m_id);
end $$;

create function krikbuzz.abandon(m_id text) returns void
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches; txt text := 'Match abandoned';
begin
  m := krikbuzz.desk(m_id);
  if m.phase = 'finished' then perform krikbuzz.refuse('This match has already finished.', 'conflict'); end if;
  update krikbuzz.predictions set status = 'void' where match_id = m_id and status = 'open';
  update krikbuzz.matches set phase = 'finished', over_open = false, result = txt,
    resume = jsonb_build_object('phase', m.phase, 'over_open', m.over_open) where id = m_id;
  perform krikbuzz.announce(jsonb_build_object('k', 'innings', 'm', m_id, 'fixture', m.fixture, 'innings', m.innings,
    'result', txt)::text);
end $$;

-- Takes back an innings ended by hand, or an abandoned match. A ball that ended one is undone instead.
create function krikbuzz.reopen(m_id text) returns void
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches;
begin
  m := krikbuzz.desk(m_id);
  if m.resume is null or m.phase = 'live' then
    perform krikbuzz.refuse('There is nothing to reopen. Undo takes back the last ball.', 'conflict');
  end if;
  if m.resume->>'phase' = 'live' then
    update krikbuzz.innings set done = false, result = null where (match_id, fixture, innings) = (m_id, m.fixture, m.innings);
    delete from krikbuzz.summaries where (match_id, fixture, innings) = (m_id, m.fixture, m.innings);
  end if;
  update krikbuzz.predictions set status = 'open' where match_id = m_id and status = 'void'
    and (fixture > m.fixture or (fixture = m.fixture and innings >= m.innings));
  update krikbuzz.matches set
    phase = m.resume->>'phase', over_open = (m.resume->>'over_open')::boolean, result = null, resume = null
  where id = m_id;
end $$;

-- Fewer overs after rain, and a new target if the chase is on or about to start.
create function krikbuzz.revise(m_id text, new_overs int, new_target int) returns void
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches; inn krikbuzz.innings;
begin
  m := krikbuzz.desk(m_id);
  if m.phase = 'finished' then perform krikbuzz.refuse('This match has already finished.', 'conflict'); end if;
  if new_overs is null or new_overs not between 1 and 50 then perform krikbuzz.refuse('Overs must be from 1 to 50.'); end if;
  if m.phase = 'live' then
    select * into inn from krikbuzz.innings where (match_id, fixture, innings) = (m_id, m.fixture, m.innings);
    if new_overs * 6 <= inn.legal_balls or new_overs < m.over_no then
      perform krikbuzz.refuse('More overs than that have been bowled. End the innings instead.', 'conflict');
    end if;
  end if;
  if new_target is not null then
    if m.phase = 'innings_over' then
      if new_target < 1 then perform krikbuzz.refuse('The target must be at least 1.'); end if;
    elsif m.phase = 'live' and m.innings = 2 then
      if new_target <= inn.runs then perform krikbuzz.refuse('They already have that many runs.'); end if;
      update krikbuzz.innings set target = new_target where (match_id, fixture, innings) = (m_id, m.fixture, 2);
    else
      perform krikbuzz.refuse('A target can be set once the first innings is over.', 'conflict');
    end if;
    update krikbuzz.matches set revised_target = new_target where id = m_id;
  end if;
  update krikbuzz.matches set overs = new_overs where id = m_id;
  update krikbuzz.predictions set status = 'void' where match_id = m_id and status = 'open' and over_no > new_overs;
end $$;

-- Takes back the latest ball. The state saved before it is put back, and a row of kind 'undo' takes the next
-- number, so a fan who reconnects gets the correction too.
create function krikbuzz.undo_ball(m_id text, by_user uuid default null) returns jsonb
language plpgsql set search_path = '' as $$
declare
  m krikbuzz.matches; b krikbuzz.balls; u krikbuzz.balls; saved jsonb;
  old krikbuzz.matches; inn krikbuzz.innings;   -- the match and the innings as they were before the ball
begin
  m := krikbuzz.desk(m_id);
  select * into b from krikbuzz.balls where match_id = m_id and kind = 'ball' and not undone order by seq desc limit 1;
  if not found then perform krikbuzz.refuse('There is no ball to undo.', 'conflict'); end if;
  if m.resume is not null then perform krikbuzz.refuse('Reopen the innings first, then undo.', 'conflict'); end if;
  select state into saved from krikbuzz.ball_undo where match_id = m_id and seq = b.seq;
  if saved is null then perform krikbuzz.refuse('That ball is too old to undo.', 'conflict'); end if;
  old := jsonb_populate_record(null::krikbuzz.matches, saved->'match');
  inn := jsonb_populate_record(null::krikbuzz.innings, saved->'innings');

  -- The scorecard. An innings that opened after this ball goes completely.
  delete from krikbuzz.batting where match_id = m_id and fixture = b.fixture and innings >= b.innings;
  delete from krikbuzz.bowling where match_id = m_id and fixture = b.fixture and innings >= b.innings;
  delete from krikbuzz.innings where match_id = m_id and fixture = b.fixture and innings > b.innings;
  insert into krikbuzz.batting select * from jsonb_populate_recordset(null::krikbuzz.batting, saved->'batting');
  insert into krikbuzz.bowling select * from jsonb_populate_recordset(null::krikbuzz.bowling, saved->'bowling');
  update krikbuzz.innings set runs = inn.runs, wickets = inn.wickets, legal_balls = inn.legal_balls, extras = inn.extras,
    done = false, result = null
  where (match_id, fixture, innings) = (m_id, b.fixture, b.innings);
  update krikbuzz.matches set last_seq = m.last_seq + 1, innings = old.innings, phase = old.phase, over_no = old.over_no,
    over_legal = old.over_legal, over_runs = old.over_runs, over_open = old.over_open, striker = old.striker,
    non_striker = old.non_striker, bowler = old.bowler, last_bowler = old.last_bowler, free_hit = old.free_hit, result = null
  where id = m_id;

  -- The fans' predictions, if this ball had ended an over or the innings.
  if b.over_done then
    update krikbuzz.predictions set status = 'open', points = 0, actual_runs = null
    where (match_id, fixture, innings, over_no) = (m_id, b.fixture, b.innings, b.over_no) and status = 'scored';
  end if;
  if b.innings_done then
    update krikbuzz.predictions set status = 'open'
    where (match_id, fixture, innings) = (m_id, b.fixture, b.innings) and status = 'void' and over_no <= m.overs;
    delete from krikbuzz.summaries where match_id = m_id and fixture = b.fixture and innings >= b.innings;
  end if;

  -- The new row carries the corrected score, and no runs or wicket of its own.
  update krikbuzz.balls set undone = true where match_id = m_id and seq = b.seq;
  u := b;
  u.seq := m.last_seq + 1; u.kind := 'undo'; u.undoes := b.seq; u.undone := false; u.bowled_at := clock_timestamp();
  u.commentary := null; u.scored_by := by_user; u.over_done := false; u.innings_done := false;
  u.runs_bat := 0; u.extras := 0; u.extra_type := null; u.legal := false;
  u.is_wicket := false; u.wicket_kind := null; u.fielder_name := null; u.out_player := null; u.out_name := null;
  u.score_runs := inn.runs; u.score_wickets := inn.wickets; u.score_legal := inn.legal_balls;
  insert into krikbuzz.balls select (u).*;
  perform krikbuzz.announce(jsonb_build_object('k', 'ball', 'm', m_id, 'b', krikbuzz.ball_json(u))::text);
  return krikbuzz.ball_json(u);
end $$;

-- Changes what is written about a ball, never what it scored. An AI line is only as good as its facts, so when the
-- scorer changes where the ball went, how fast or how full it was, that line is cleared and the model writes a new one.
create function krikbuzz.edit_ball(m_id text, s bigint, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare b krikbuzz.balls; own text := nullif(trim(p->>'commentary'), '');
begin
  perform krikbuzz.desk(m_id);
  update krikbuzz.balls set
    commentary = case
      when p ? 'commentary' then own
      when commentary_source = 'ai' and p ?| array['angle', 'distance', 'length', 'speed'] then null
      else commentary end,
    commentary_claimed_at = case when own is null then null else commentary_claimed_at end,
    commentary_source = case when own is not null then 'scorer' when p ? 'commentary' then 'ai' else commentary_source end,
    shot_angle = case when p ? 'angle' then (p->>'angle')::int else shot_angle end,
    shot_distance = case when p ? 'distance' then (p->>'distance')::int else shot_distance end,
    length = case when p ? 'length' then p->>'length' else length end,
    speed_kph = case when p ? 'speed' then (p->>'speed')::int else speed_kph end
  where match_id = m_id and seq = s and kind = 'ball' and not undone returning * into b;
  if not found then perform krikbuzz.refuse('That ball isn''t in the match any more.', 'missing'); end if;
  perform krikbuzz.announce(jsonb_build_object('k', 'edit', 'm', m_id, 'b', krikbuzz.ball_json(b))::text);
  return krikbuzz.ball_json(b);
end $$;

-- The only way in from the desk. One press is one transaction: the change, its line in the activity log and its id
-- commit together, so a press that is sent twice does nothing the second time.
-- `after` is the last sequence number the scorer had seen when they pressed.
create function krikbuzz.act(m_id text, a jsonb, by_user uuid) returns boolean
language plpgsql set search_path = '' as $$
declare
  m krikbuzz.matches; b jsonb; note text; kind text := a->>'kind';
  who text := (select name from krikbuzz.users where id = by_user);
begin
  m := krikbuzz.desk(m_id);
  insert into krikbuzz.desk_actions (match_id, id) values (m_id, (a->>'id')::uuid) on conflict do nothing;
  if not found then return false; end if;
  if (a->>'after')::bigint is distinct from m.last_seq then
    perform krikbuzz.refuse('Someone else has scored since you last looked, so this wasn''t added.', 'stale');
  end if;
  case kind
    when 'ball' then perform krikbuzz.record_ball(m_id, coalesce(a->'ball', '{}') || jsonb_build_object('by', by_user));
    when 'bowler' then perform krikbuzz.set_bowler(m_id, a->>'player');
    when 'swap' then perform krikbuzz.swap_strike(m_id);
    when 'undo' then
      b := krikbuzz.undo_ball(m_id, by_user);
      note := 'Took back ball ' || (b->>'overText') || ', ' || (b->'bowler'->>'name') || ' to ' || (b->'batter'->>'name');
    when 'batter' then
      perform krikbuzz.change_batter(m_id, a->>'out', a->>'in', coalesce((a->>'mistake')::boolean, false));
      note := (select name from krikbuzz.players where id = a->>'out')
        || case when (a->>'mistake')::boolean then ' replaced by ' else ' retired hurt, replaced by ' end
        || (select name from krikbuzz.players where id = a->>'in');
    when 'toss' then
      perform krikbuzz.set_toss(m_id, a->>'winner', a->>'choice');
      note := (select name from krikbuzz.teams where id = a->>'winner') || ' won the toss and chose to ' || (a->>'choice');
    when 'start' then
      perform krikbuzz.open_innings(m_id, a->>'striker', a->>'nonStriker', a->>'bowler');
      note := 'Started innings ' || (select innings from krikbuzz.matches where id = m_id);
    when 'close' then perform krikbuzz.close_innings(m_id); note := 'Ended innings ' || m.innings || ' by hand';
    when 'reopen' then perform krikbuzz.reopen(m_id); note := 'Reopened play';
    when 'abandon' then perform krikbuzz.abandon(m_id); note := 'Abandoned the match';
    when 'revise' then
      perform krikbuzz.revise(m_id, (a->>'overs')::int, (a->>'target')::int);
      note := 'Revised to ' || (a->>'overs') || ' overs' || coalesce(', target ' || (a->>'target'), '');
    else perform krikbuzz.refuse('That isn''t something the desk can do.');
  end case;
  if note is not null then
    insert into krikbuzz.audit (user_id, user_name, action, match_id, detail)
    values (by_user, coalesce(who, 'System'), kind, m_id, note);
  end if;
  if kind not in ('ball', 'undo') then perform krikbuzz.changed(m_id); end if;
  return true;
end $$;

-- Everything the desk shows, read in one statement so its parts always agree. It carries the
-- last `recent` balls: two overs after each press, the whole innings when the desk opens.
create function krikbuzz.desk_json(m_id text, recent int default 12) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id, 'title', m.title, 'venue', m.venue, 'mode', m.mode, 'practice', m.practice,
    'startsAt', m.starts_at, 'archived', m.archived,
    'overs', m.overs, 'bowlerLimit', krikbuzz.bowler_balls(m) / 6, 'revised', m.revised_target is not null,
    'phase', m.phase, 'seq', m.last_seq, 'result', m.result, 'canReopen', m.resume is not null,
    'home', coalesce(m.home_team, i.batting_team), 'away', coalesce(m.away_team, i.bowling_team),
    'toss', case when m.toss_winner is not null then jsonb_build_object('winner', m.toss_winner, 'choice', m.toss_choice) end,
    'innings', m.innings, 'batting', i.batting_team, 'bowling', i.bowling_team,
    'striker', m.striker, 'nonStriker', m.non_striker, 'bowler', m.bowler, 'lastBowler', m.last_bowler, 'freeHit', m.free_hit,
    'over', jsonb_build_object('no', m.over_no, 'legal', m.over_legal, 'runs', m.over_runs, 'open', m.over_open),
    'score', jsonb_build_object('runs', coalesce(i.runs, 0), 'wickets', coalesce(i.wickets, 0),
      'legalBalls', coalesce(i.legal_balls, 0), 'extras', coalesce(i.extras, 0), 'target', i.target))
  || jsonb_build_object(
    'first', (select jsonb_build_object('team', f.batting_team, 'runs', f.runs, 'wickets', f.wickets, 'legalBalls', f.legal_balls)
      from krikbuzz.innings f where (f.match_id, f.fixture, f.innings) = (m.id, m.fixture, 1) and f.done),
    'teams', (select jsonb_object_agg(t.id, jsonb_build_object('id', t.id, 'name', t.name, 'short', t.short, 'colour', t.colour))
      from krikbuzz.teams t where t.id in (m.home_team, m.away_team, i.batting_team, i.bowling_team)),
    'squads', (select jsonb_object_agg(t.id, (select coalesce(jsonb_agg(jsonb_build_object('id', p.id,
          'name', p.name, 'role', p.role, 'style', p.bowl_style,
          'captain', coalesce(l.captain, false), 'keeper', coalesce(l.keeper, p.role = 'wk')) order by s.spot), '[]')
        from krikbuzz.side(m.id, t.id) s join krikbuzz.players p on p.id = s.player_id
        left join krikbuzz.lineups l on l.match_id = m.id and l.player_id = p.id))
      from krikbuzz.teams t where t.id in (m.home_team, m.away_team, i.batting_team, i.bowling_team)),
    'batters', (select coalesce(jsonb_agg(jsonb_build_object('id', b.player_id,
        'runs', b.runs, 'balls', b.balls, 'fours', b.fours, 'sixes', b.sixes,
        'out', b.out_text, 'outKind', b.out_kind) order by b.position), '[]')
      from krikbuzz.batting b where (b.match_id, b.fixture, b.innings) = (m.id, m.fixture, m.innings)),
    'bowlers', (select coalesce(jsonb_agg(jsonb_build_object('id', w.player_id,
        'legalBalls', w.legal_balls, 'runs', w.runs, 'wickets', w.wickets,
        'wides', w.wides, 'noBalls', w.no_balls, 'maidens', w.maidens) order by w.position), '[]')
      from krikbuzz.bowling w where (w.match_id, w.fixture, w.innings) = (m.id, m.fixture, m.innings)),
    'balls', (select coalesce(jsonb_agg(krikbuzz.ball_json(x) order by x.seq), '[]')
      from (select * from krikbuzz.balls z where (z.match_id, z.fixture, z.innings) = (m.id, m.fixture, m.innings)
        and z.kind = 'ball' and not z.undone order by z.seq desc limit recent) x))
  from krikbuzz.matches m
  left join krikbuzz.innings i on (i.match_id, i.fixture, i.innings) = (m.id, m.fixture, m.innings)
  where m.id = m_id
$$;
