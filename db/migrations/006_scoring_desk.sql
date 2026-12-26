-- Human scoring. The simulator and the scorer's desk both end up in record_ball(), so
-- there is one set of cricket rules. Balls are never deleted: a correction is a new row
-- with its own sequence number, which is how a fan who was offline hears about it.

alter table krikbuzz.users drop constraint users_role_check;
alter table krikbuzz.users
  add constraint users_role_check check (role in ('fan', 'admin', 'owner')),
  add column session_version int not null default 1,   -- raised to log every device out
  add column shared boolean not null default false,     -- a public test login: its password can't be changed
  add column muted_until timestamptz;

alter table krikbuzz.players
  add column active boolean not null default true,      -- a player who has played is retired, never deleted
  alter column bat_order drop not null,
  drop constraint players_team_id_bat_order_key,
  add constraint players_order unique (team_id, bat_order) deferrable initially deferred;

alter table krikbuzz.matches
  add column mode text not null default 'auto' check (mode in ('auto', 'manual')),
  add column practice boolean not null default false,   -- never listed for fans
  add column bowler_limit int,                          -- overs per bowler; null means a fifth of the innings
  add column revised_target int,                        -- set by the scorer after rain
  add column resume jsonb,                              -- where to go back to if an innings was ended by hand
  add column venue text not null default '',
  add column home_team text references krikbuzz.teams (id),
  add column away_team text references krikbuzz.teams (id),
  add column toss_winner text references krikbuzz.teams (id),
  add column toss_choice text check (toss_choice in ('bat', 'bowl')),
  add column free_hit boolean not null default false,
  add column archived boolean not null default false,
  add column starts_at timestamptz,
  add column created_by uuid references krikbuzz.users (id) on delete set null,
  add column created_at timestamptz not null default now();
alter table krikbuzz.matches drop constraint matches_phase_check;
alter table krikbuzz.matches add constraint matches_phase_check
  check (phase in ('scheduled', 'live', 'innings_over', 'match_over', 'finished'));

alter table krikbuzz.teams
  add column created_by uuid references krikbuzz.users (id) on delete set null,
  add column created_at timestamptz not null default now();
alter table krikbuzz.innings add column lock_over int not null default 0;
alter table krikbuzz.bowling add column maidens int not null default 0;

alter table krikbuzz.balls
  add column kind text not null default 'ball' check (kind in ('ball', 'undo')),
  add column undoes bigint,
  add column undone boolean not null default false,
  add column out_player text,
  add column out_name text,
  add column free_hit boolean not null default false,
  add column commentary_source text not null default 'ai' check (commentary_source in ('ai', 'scorer')),
  add column scored_by uuid references krikbuzz.users (id) on delete set null,
  -- A scorer may not know these. Unknown is stored as unknown, never as a guess.
  alter column speed_kph drop not null,
  alter column length drop not null,
  alter column shot_angle drop not null,
  alter column shot_distance drop not null;

-- Who is playing. The demo has no rows here and uses whole teams.
create table krikbuzz.lineups (
  match_id text not null references krikbuzz.matches (id) on delete cascade,
  team_id text not null references krikbuzz.teams (id),
  player_id text not null references krikbuzz.players (id),
  position int not null,
  captain boolean not null default false,
  keeper boolean not null default false,
  primary key (match_id, player_id)
);
create table krikbuzz.match_scorers (
  match_id text not null references krikbuzz.matches (id) on delete cascade,
  user_id uuid not null references krikbuzz.users (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (match_id, user_id)
);
create index match_scorers_user on krikbuzz.match_scorers (user_id);

-- Every press at the desk carries an id. The same press sent twice, on a bad network, counts once.
create table krikbuzz.desk_actions (
  match_id text not null references krikbuzz.matches (id) on delete cascade,
  id uuid not null,
  at timestamptz not null default clock_timestamp(),
  primary key (match_id, id)
);

create table krikbuzz.ball_undo (
  match_id text not null, seq bigint not null, state jsonb not null,
  primary key (match_id, seq)
);

create table krikbuzz.audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  user_id uuid references krikbuzz.users (id) on delete set null,
  user_name text not null,
  action text not null,
  match_id text,
  detail text not null default ''
);
create index audit_recent on krikbuzz.audit (id desc);

alter table krikbuzz.chat add column hidden boolean not null default false;
create table krikbuzz.chat_blocked (
  id bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  match_id text not null, user_id uuid references krikbuzz.users (id) on delete cascade,
  user_name text not null, text text not null,
  caught_by text not null check (caught_by in ('rules', 'ai'))
);
create table krikbuzz.ask_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  match_id text not null, question text not null, answer text not null,
  refused boolean not null, source text not null, ms int not null
);
create table krikbuzz.ai_stats (
  hour timestamptz not null, feature text not null,
  calls int not null default 0, failed int not null default 0, rejected int not null default 0, ms bigint not null default 0,
  primary key (hour, feature)
);
-- How many fans each server instance is serving. A row not refreshed for 30 seconds no longer counts.
create table krikbuzz.presence (
  instance uuid not null,
  match_id text not null references krikbuzz.matches (id) on delete cascade,
  fans int not null,
  at timestamptz not null default clock_timestamp(),
  primary key (instance, match_id)
);
-- One phone can follow the wickets of more than one match.
alter table krikbuzz.push_subscriptions drop constraint push_subscriptions_pkey, add primary key (endpoint, match_id);

do $$
declare t text;
begin
  foreach t in array array['ball_undo', 'audit', 'chat_blocked', 'ask_log', 'ai_stats', 'lineups', 'match_scorers', 'desk_actions', 'presence'] loop
    execute format('alter table krikbuzz.%I enable row level security', t);
  end loop;
end $$;

create or replace function krikbuzz.ball_json(b krikbuzz.balls) returns jsonb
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
    'out', case when b.is_wicket then jsonb_build_object('id', coalesce(b.out_player, b.striker), 'name', coalesce(b.out_name, b.striker_name)) end)
  || jsonb_build_object(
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

-- Rule breaches carry a hint, which the API turns into a status code.
create function krikbuzz.refuse(message text, hint text default 'invalid') returns void
language plpgsql set search_path = '' as $$
begin raise exception '%', message using errcode = 'P0001', hint = refuse.hint; end $$;

create function krikbuzz.changed(m_id text) returns void
language sql volatile set search_path = '' as $$
  select pg_notify('krikbuzz', jsonb_build_object('k', 'match', 'm', m_id)::text)
$$;

-- The players of one side in one match, in batting order.
create function krikbuzz.side(m_id text, team text) returns table (player_id text, spot int)
language sql stable set search_path = '' as $$
  select l.player_id, l.position from krikbuzz.lineups l where l.match_id = m_id and l.team_id = team
  union all
  select p.id, p.bat_order from krikbuzz.players p
  where p.team_id = team and p.active and not exists (select 1 from krikbuzz.lineups l where l.match_id = m_id)
$$;

create function krikbuzz.bowler_balls(m krikbuzz.matches) returns int
language sql immutable set search_path = '' as $$ select coalesce(m.bowler_limit, ceil(m.overs / 5.0)::int) * 6 $$;

-- Nobody bowls two overs in a row, or more than the limit. Whoever has overs left to burn is preferred.
create or replace function krikbuzz.pick_bowler(m krikbuzz.matches, team text) returns text
language sql volatile set search_path = '' as $$
  select p.id
  from krikbuzz.side(m.id, team) s join krikbuzz.players p on p.id = s.player_id
  left join krikbuzz.bowling b on b.match_id = m.id and b.fixture = m.fixture and b.innings = m.innings and b.player_id = p.id
  where p.id is distinct from m.last_bowler and coalesce(b.legal_balls, 0) < krikbuzz.bowler_balls(m)
  order by p.bowl_skill > 0 desc, coalesce(b.legal_balls, 0) / 6 + random() * 1.4 - p.bowl_skill / 100.0
  limit 1
$$;

drop function krikbuzz.start_innings(text, int, int, text, text, int);
create function krikbuzz.start_innings(m_id text, fx int, inn int, bat text, bowl text, tgt int,
  s1 text default null, s2 text default null, first_bowler text default null) returns void
language plpgsql set search_path = '' as $$
begin
  s1 := coalesce(s1, (select player_id from krikbuzz.side(m_id, bat) order by spot limit 1));
  s2 := coalesce(s2, (select player_id from krikbuzz.side(m_id, bat) order by spot offset 1 limit 1));
  insert into krikbuzz.innings (match_id, fixture, innings, batting_team, bowling_team, target)
  values (m_id, fx, inn, bat, bowl, tgt);
  insert into krikbuzz.batting (match_id, fixture, innings, player_id, position) values (m_id, fx, inn, s1, 1), (m_id, fx, inn, s2, 2);
  update krikbuzz.matches set
    innings = inn, phase = 'live', over_no = 0, over_legal = 0, over_runs = 0, over_open = false, free_hit = false,
    striker = s1, non_striker = s2, bowler = first_bowler, last_bowler = null, result = null, resume = null
  where id = m_id;
end $$;

-- Everything about the innings that a ball can change, for undo.
create function krikbuzz.innings_state(m krikbuzz.matches) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'match', to_jsonb(m),
    'innings', (select to_jsonb(i) from krikbuzz.innings i where i.match_id = m.id and i.fixture = m.fixture and i.innings = m.innings),
    'batting', (select coalesce(jsonb_agg(to_jsonb(b)), '[]') from krikbuzz.batting b where b.match_id = m.id and b.fixture = m.fixture and b.innings = m.innings),
    'bowling', (select coalesce(jsonb_agg(to_jsonb(b)), '[]') from krikbuzz.bowling b where b.match_id = m.id and b.fixture = m.fixture and b.innings = m.innings))
$$;

-- Not batted yet, or went off hurt and is able to come back.
create function krikbuzz.can_come_in(m krikbuzz.matches, team text, p text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from krikbuzz.side(m.id, team) where player_id = p)
    and not exists (select 1 from krikbuzz.batting x where x.match_id = m.id and x.fixture = m.fixture and x.innings = m.innings
      and x.player_id = p and x.out_kind is distinct from 'retired hurt')
$$;

create function krikbuzz.send_in(m krikbuzz.matches, p text) returns void
language sql volatile set search_path = '' as $$
  insert into krikbuzz.batting (match_id, fixture, innings, player_id, position)
  values (m.id, m.fixture, m.innings, p,
    (select coalesce(max(position), 0) + 1 from krikbuzz.batting where match_id = m.id and fixture = m.fixture and innings = m.innings))
  on conflict (match_id, fixture, innings, player_id) do update set out_kind = null, out_text = null
$$;

create function krikbuzz.end_innings(m_id text) returns void
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches; inn krikbuzz.innings; txt text; winner text; margin int;
begin
  select * into m from krikbuzz.matches where id = m_id;
  select * into inn from krikbuzz.innings where match_id = m_id and fixture = m.fixture and innings = m.innings;
  -- Overs that were never bowled cannot be scored.
  update krikbuzz.predictions set status = 'void'
  where match_id = m_id and fixture = m.fixture and innings = m.innings and status = 'open';
  insert into krikbuzz.summaries (match_id, fixture, innings) values (m_id, m.fixture, m.innings) on conflict do nothing;
  if m.innings = 1 then
    m.phase := 'innings_over';
  else
    m.phase := case m.mode when 'auto' then 'match_over' else 'finished' end;
    margin := inn.target - 1 - inn.runs;
    if inn.runs >= inn.target then
      select name into winner from krikbuzz.teams where id = inn.batting_team;
      margin := (select count(*) from krikbuzz.side(m_id, inn.batting_team)) - 1 - inn.wickets;
      txt := winner || ' won by ' || margin || case when margin = 1 then ' wicket' else ' wickets' end;
    elsif margin = 0 then
      txt := 'Match tied';
    else
      select name into winner from krikbuzz.teams where id = inn.bowling_team;
      txt := winner || ' won by ' || margin || case when margin = 1 then ' run' else ' runs' end;
    end if;
    if m.revised_target is not null then txt := txt || ' (revised target)'; end if;
  end if;
  update krikbuzz.innings set done = true, result = txt where match_id = m_id and fixture = m.fixture and innings = m.innings;
  update krikbuzz.matches set phase = m.phase, result = txt, over_open = false where id = m_id;
  perform pg_notify('krikbuzz', jsonb_build_object('k', 'innings', 'm', m_id, 'fixture', m.fixture,
    'innings', m.innings, 'result', txt)::text);
end $$;

-- The one place a ball is scored. The outcome `o` may hold:
--   bat, extra, extras, wicket, out ('striker' | 'non_striker'), fielder, nextBatter,
--   bowler, length, speed, angle, distance, commentary, by (who scored it)
create function krikbuzz.record_ball(m_id text, o jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  m krikbuzz.matches; inn krikbuzz.innings; bat krikbuzz.players; bwl krikbuzz.players;
  st krikbuzz.batting; bf krikbuzz.bowling; b krikbuzz.balls;
  r_bat int := coalesce((o->>'bat')::int, 0); ext int := coalesce((o->>'extras')::int, 0); ext_kind text := o->>'extra';
  w_kind text := o->>'wicket'; wkt boolean := o->>'wicket' is not null;
  gone text; gone_name text; fld text; next_bat text; swap text; before jsonb;
  is_legal boolean; ran int; over_end boolean; inn_end boolean; was_free boolean;
begin
  select * into m from krikbuzz.matches where id = m_id for update;
  if not found then perform krikbuzz.refuse('There is no match with that id.', 'missing'); end if;
  if m.phase <> 'live' then perform krikbuzz.refuse('Start the innings before scoring a ball.', 'conflict'); end if;
  select * into inn from krikbuzz.innings where match_id = m_id and fixture = m.fixture and innings = m.innings;
  was_free := m.free_hit;

  if r_bat not between 0 and 6 or ext not between 0 and 7 then perform krikbuzz.refuse('Those runs aren''t possible off one ball.'); end if;
  if ext_kind is null and ext > 0 or ext_kind is not null and ext < 1 then perform krikbuzz.refuse('Choose what kind of extra it was.'); end if;
  if ext_kind is not null and ext_kind not in ('wide', 'noball', 'bye', 'legbye') then perform krikbuzz.refuse('That kind of extra isn''t recognised.'); end if;
  if ext_kind in ('wide', 'bye', 'legbye') and r_bat > 0 then perform krikbuzz.refuse('Runs off the bat can''t be added to a wide or byes.'); end if;
  if wkt then
    if w_kind not in ('caught', 'bowled', 'lbw', 'run out', 'stumped', 'hit wicket') then perform krikbuzz.refuse('That kind of wicket isn''t recognised.'); end if;
    if was_free and w_kind <> 'run out' then perform krikbuzz.refuse('It''s a free hit. The only way out is a run out.'); end if;
    if ext_kind = 'noball' and w_kind <> 'run out' then perform krikbuzz.refuse('Off a no-ball, the only way out is a run out.'); end if;
    if ext_kind = 'wide' and w_kind not in ('run out', 'stumped', 'hit wicket') then perform krikbuzz.refuse('Off a wide, a batter can only be run out, stumped or hit wicket.'); end if;
    if w_kind <> 'run out' and r_bat > 0 then perform krikbuzz.refuse('Runs only count with a run out.'); end if;
  end if;

  if m.mode = 'manual' then before := krikbuzz.innings_state(m); end if;

  if not m.over_open then
    m.bowler := coalesce(o->>'bowler', m.bowler);
    if m.bowler is null or m.bowler is not distinct from m.last_bowler then perform krikbuzz.refuse('Choose who bowls this over. Nobody can bowl two in a row.', 'conflict'); end if;
    if not exists (select 1 from krikbuzz.side(m_id, inn.bowling_team) where player_id = m.bowler) then perform krikbuzz.refuse('That bowler isn''t in the fielding side.'); end if;
    if exists (select 1 from krikbuzz.bowling where match_id = m_id and fixture = m.fixture and innings = m.innings and player_id = m.bowler and legal_balls >= krikbuzz.bowler_balls(m)) then
      perform krikbuzz.refuse('That bowler has bowled every over allowed.', 'conflict');
    end if;
    m.over_no := m.over_no + 1; m.over_legal := 0; m.over_runs := 0; m.over_open := true;
    insert into krikbuzz.bowling (match_id, fixture, innings, player_id, position)
    values (m_id, m.fixture, m.innings, m.bowler,
      (select count(*) + 1 from krikbuzz.bowling where match_id = m_id and fixture = m.fixture and innings = m.innings))
    on conflict do nothing;
    -- Once an over has started it stays closed to predictions, even if its first ball is undone.
    inn.lock_over := greatest(inn.lock_over, m.over_no);
  end if;

  select * into bat from krikbuzz.players where id = m.striker;
  select * into bwl from krikbuzz.players where id = m.bowler;
  if wkt then
    gone := case when w_kind = 'run out' and o->>'out' = 'non_striker' then m.non_striker else m.striker end;
    select name into gone_name from krikbuzz.players where id = gone;
    if w_kind in ('caught', 'stumped', 'run out') then
      select name into fld from krikbuzz.players where id = o->>'fielder' and team_id = inn.bowling_team;
      if fld is null then perform krikbuzz.refuse('Choose the fielder.'); end if;
    end if;
    next_bat := o->>'nextBatter';
    if next_bat is null then
      select s.player_id into next_bat from krikbuzz.side(m_id, inn.batting_team) s
      where not exists (select 1 from krikbuzz.batting x where x.match_id = m_id and x.fixture = m.fixture and x.innings = m.innings and x.player_id = s.player_id)
      order by s.spot limit 1;
    elsif not krikbuzz.can_come_in(m, inn.batting_team, next_bat) then
      perform krikbuzz.refuse('Choose a batter who hasn''t been in yet.');
    end if;
  end if;

  is_legal := ext_kind is null or ext_kind in ('bye', 'legbye');
  ran := r_bat + case when ext_kind in ('wide', 'noball') then ext - 1 else ext end;

  update krikbuzz.batting set
    runs = runs + r_bat,
    balls = balls + case when ext_kind is distinct from 'wide' then 1 else 0 end,
    fours = fours + case when r_bat = 4 then 1 else 0 end,
    sixes = sixes + case when r_bat = 6 then 1 else 0 end
  where match_id = m_id and fixture = m.fixture and innings = m.innings and player_id = m.striker;
  if wkt then
    update krikbuzz.batting set out_kind = w_kind, out_text = case w_kind
      when 'caught' then case when o->>'fielder' = m.bowler then 'c & b ' || bwl.name else 'c ' || fld || ' b ' || bwl.name end
      when 'bowled' then 'b ' || bwl.name
      when 'lbw' then 'lbw b ' || bwl.name
      when 'stumped' then 'st ' || fld || ' b ' || bwl.name
      when 'hit wicket' then 'hit wicket b ' || bwl.name
      when 'run out' then 'run out (' || fld || ')' end
    where match_id = m_id and fixture = m.fixture and innings = m.innings and player_id = gone;
  end if;
  select * into st from krikbuzz.batting where match_id = m_id and fixture = m.fixture and innings = m.innings and player_id = m.striker;

  update krikbuzz.bowling set
    legal_balls = legal_balls + is_legal::int,
    -- Byes run off a no-ball are the keeper's problem, not the bowler's.
    runs = runs + r_bat + case ext_kind when 'wide' then ext when 'noball' then 1 else 0 end,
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
  -- Over when nobody is left to come in, the overs are done, or the target is reached.
  inn_end := (wkt and next_bat is null) or inn.legal_balls >= m.overs * 6 or (inn.target is not null and inn.runs >= inn.target);

  insert into krikbuzz.balls (match_id, seq, fixture, innings, over_no, ball_no, legal,
    striker, striker_name, striker_runs, striker_balls, non_striker, non_striker_name,
    bowler, bowler_name, bowler_wickets, bowler_runs, runs_bat, extras, extra_type,
    is_wicket, wicket_kind, fielder_name, out_player, out_name, free_hit, score_runs, score_wickets, score_legal, target,
    batting_short, bowling_short, speed_kph, length, shot_angle, shot_distance, over_done, innings_done,
    commentary, commentary_source, scored_by)
  values (m_id, m.last_seq, m.fixture, m.innings, m.over_no, m.over_legal, is_legal,
    m.striker, bat.name, st.runs, st.balls, m.non_striker,
    (select name from krikbuzz.players where id = m.non_striker),
    m.bowler, bwl.name, bf.wickets, bf.runs, r_bat, ext, ext_kind,
    wkt, w_kind, fld, gone, gone_name, was_free, inn.runs, inn.wickets, inn.legal_balls, inn.target,
    (select short from krikbuzz.teams where id = inn.batting_team),
    (select short from krikbuzz.teams where id = inn.bowling_team),
    (o->>'speed')::int, o->>'length', (o->>'angle')::int, (o->>'distance')::int, over_end or inn_end, inn_end,
    o->>'commentary', case when o->>'commentary' is null then 'ai' else 'scorer' end, (o->>'by')::uuid)
  returning * into b;
  if before is not null then insert into krikbuzz.ball_undo values (m_id, b.seq, before); end if;

  if next_bat is not null and not inn_end then
    perform krikbuzz.send_in(m, next_bat);
    if gone = m.striker then m.striker := next_bat; else m.non_striker := next_bat; end if;
  end if;
  if (ran % 2 = 1) <> over_end then   -- running an odd number and changing ends cancel out
    swap := m.striker; m.striker := m.non_striker; m.non_striker := swap;
  end if;
  m.free_hit := ext_kind is not distinct from 'noball' or (was_free and ext_kind is not distinct from 'wide');

  perform pg_notify('krikbuzz', jsonb_build_object('k', 'ball', 'm', m_id, 'b', krikbuzz.ball_json(b))::text);

  if over_end or inn_end then
    if over_end and not exists (select 1 from krikbuzz.balls x where x.match_id = m_id and x.fixture = m.fixture and x.innings = m.innings
      and x.over_no = m.over_no and x.kind = 'ball' and not x.undone
      and (x.runs_bat > 0 or x.extra_type in ('wide', 'noball'))) then
      update krikbuzz.bowling set maidens = maidens + 1
      where match_id = m_id and fixture = m.fixture and innings = m.innings and player_id = m.bowler;
    end if;
    m.last_bowler := m.bowler; m.over_open := false; m.bowler := null;
    update krikbuzz.predictions p set
      status = 'scored', actual_runs = m.over_runs, points = krikbuzz.points_for(p.bucket, m.over_runs)
    where p.match_id = m_id and p.fixture = m.fixture and p.innings = m.innings
      and p.over_no = m.over_no and p.status = 'open';
    perform pg_notify('krikbuzz', jsonb_build_object('k', 'over', 'm', m_id, 'fixture', m.fixture,
      'innings', m.innings, 'over', m.over_no, 'runs', m.over_runs,
      'bucket', krikbuzz.bucket_of(m.over_runs))::text);
  end if;

  update krikbuzz.innings set runs = inn.runs, wickets = inn.wickets, legal_balls = inn.legal_balls,
    extras = inn.extras, lock_over = inn.lock_over
  where match_id = m_id and fixture = m.fixture and innings = m.innings;
  update krikbuzz.matches set last_seq = m.last_seq, over_no = m.over_no,
    over_legal = m.over_legal, over_runs = m.over_runs, over_open = m.over_open, striker = m.striker,
    non_striker = m.non_striker, bowler = m.bowler, last_bowler = m.last_bowler, free_hit = m.free_hit, resume = null
  where id = m_id;
  if inn_end then perform krikbuzz.end_innings(m_id); end if;
  return krikbuzz.ball_json(b);
end $$;

-- Invents one believable delivery, then hands it to record_ball like any scorer would.
create or replace function krikbuzz.bowl(m_id text) returns jsonb
language plpgsql set search_path = '' as $$
declare
  m krikbuzz.matches; inn krikbuzz.innings; bat krikbuzz.players; bwl krikbuzz.players; o jsonb;
  edge numeric; attack numeric; w numeric[]; pick numeric; total numeric := 0; k int := 0;
  roll numeric; kind text; fld text; dist int;
begin
  select * into strict m from krikbuzz.matches where id = m_id for update;
  -- Breaks take no time: the next ball always opens the next innings or match.
  if m.phase = 'match_over' then
    perform krikbuzz.start_fixture(m_id);
    select * into m from krikbuzz.matches where id = m_id;
  elsif m.phase = 'innings_over' and m.mode = 'auto' then
    select * into inn from krikbuzz.innings where match_id = m_id and fixture = m.fixture and innings = 1;
    perform krikbuzz.start_innings(m_id, m.fixture, 2, inn.bowling_team, inn.batting_team, inn.runs + 1);
    select * into m from krikbuzz.matches where id = m_id;
  elsif m.phase <> 'live' then
    perform krikbuzz.refuse(case m.phase when 'finished' then 'This match has finished.' else 'Start the innings before bowling a ball.' end, 'conflict');
  end if;
  select * into inn from krikbuzz.innings where match_id = m_id and fixture = m.fixture and innings = m.innings;

  if not m.over_open and (m.bowler is null or m.bowler is not distinct from m.last_bowler) then m.bowler := krikbuzz.pick_bowler(m, inn.bowling_team); end if;
  select * into bat from krikbuzz.players where id = m.striker;
  select * into bwl from krikbuzz.players where id = m.bowler;
  edge := (bat.bat_skill - bwl.bowl_skill) / 100.0;
  attack := case when m.over_no <= m.overs * 0.3 then 1.1 when m.over_no > m.overs * 0.8 then 1.55 else 0.9 end;
  if inn.target is not null and inn.legal_balls < m.overs * 6 then
    attack := attack * least(1.5, greatest(0.75, (inn.target - inn.runs) * 6.0 / (m.overs * 6 - inn.legal_balls) / 8.2));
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

  if k = 7 then
    roll := random();
    kind := case when roll < 0.58 then 'caught' when roll < 0.78 then 'bowled' when roll < 0.90 then 'lbw'
      when roll < 0.95 or bwl.bowl_style = 'pace' then 'run out' else 'stumped' end;
    if m.free_hit then kind := null; k := 1; end if;   -- a free hit that would have been out
  end if;
  if kind = 'stumped' then
    select p.id into fld from krikbuzz.side(m_id, inn.bowling_team) s join krikbuzz.players p on p.id = s.player_id where p.role = 'wk' limit 1;
  end if;
  if kind in ('caught', 'run out') or (kind = 'stumped' and fld is null) then
    select player_id into fld from krikbuzz.side(m_id, inn.bowling_team) where player_id <> m.bowler order by random() limit 1;
  end if;
  o := case k
    when 1 then '{}' when 2 then '{"bat":1}' when 3 then '{"bat":2}' when 4 then '{"bat":3}' when 5 then '{"bat":4}' when 6 then '{"bat":6}'
    when 7 then jsonb_build_object('wicket', kind, 'fielder', fld)
    when 8 then '{"extra":"wide","extras":1}'
    when 9 then jsonb_build_object('extra', 'noball', 'extras', 1, 'bat', (array[0, 1, 4])[1 + floor(random() * 3)::int])
    when 10 then '{"extra":"bye","extras":1}' else '{"extra":"legbye","extras":1}' end::jsonb;

  dist := case
    when k = 6 then 68 + floor(random() * 34)::int
    when (o->>'bat')::int = 4 then 64 + floor(random() * 6)::int
    when kind = 'caught' then 18 + floor(random() * 46)::int
    when k in (7, 8) then 0
    when coalesce((o->>'bat')::int, 0) = 0 then floor(random() * 16)::int
    else 20 + (o->>'bat')::int * 10 + floor(random() * 14)::int end;
  return krikbuzz.record_ball(m_id, o || jsonb_build_object('bowler', m.bowler, 'distance', dist, 'angle', floor(random() * 360)::int,
    'speed', case when bwl.bowl_style = 'pace' then 128 + floor(random() * 22)::int else 80 + floor(random() * 17)::int end,
    'length', (array['yorker', 'full', 'good length', 'good length', 'short'])[1 + floor(random() * 5)::int]));
end $$;

create or replace function krikbuzz.tick(m_id text) returns boolean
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

create function krikbuzz.desk(m_id text) returns krikbuzz.matches
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches;
begin
  select * into m from krikbuzz.matches where id = m_id for update;
  if not found then perform krikbuzz.refuse('There is no match with that id.', 'missing'); end if;
  if m.mode <> 'manual' then perform krikbuzz.refuse('The simulator scores this match. Create your own to score by hand.', 'conflict'); end if;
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
    select * into prev from krikbuzz.innings where match_id = m_id and fixture = m.fixture and innings = 1;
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
  if inn = 1 then update krikbuzz.matches set fixture = 1, fixture_start_seq = last_seq + 1 where id = m_id; m.fixture := 1; end if;
  perform krikbuzz.start_innings(m_id, m.fixture, inn, bat, fld, tgt, s1, s2, first_bowler);
end $$;

create function krikbuzz.set_bowler(m_id text, p text) returns void
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches; inn krikbuzz.innings;
begin
  m := krikbuzz.desk(m_id);
  if m.phase <> 'live' or m.over_open then perform krikbuzz.refuse('You can change the bowler when the over ends.', 'conflict'); end if;
  select * into inn from krikbuzz.innings where match_id = m_id and fixture = m.fixture and innings = m.innings;
  if p is null or not exists (select 1 from krikbuzz.side(m_id, inn.bowling_team) where player_id = p) then perform krikbuzz.refuse('That bowler isn''t in the fielding side.'); end if;
  if p is not distinct from m.last_bowler then perform krikbuzz.refuse('Nobody can bowl two overs in a row.', 'conflict'); end if;
  if exists (select 1 from krikbuzz.bowling where match_id = m_id and fixture = m.fixture and innings = m.innings and player_id = p
    and legal_balls >= krikbuzz.bowler_balls(m)) then perform krikbuzz.refuse('That bowler has bowled every over allowed.', 'conflict'); end if;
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
  if m.phase <> 'live' or off is null or off not in (m.striker, m.non_striker) then perform krikbuzz.refuse('That batter isn''t at the crease.', 'conflict'); end if;
  select * into inn from krikbuzz.innings where match_id = m_id and fixture = m.fixture and innings = m.innings;
  if on_ is null or not krikbuzz.can_come_in(m, inn.batting_team, on_) then perform krikbuzz.refuse('Choose a batter who hasn''t been in yet.'); end if;
  select * into b from krikbuzz.batting where match_id = m_id and fixture = m.fixture and innings = m.innings and player_id = off;
  if mistake then
    if b.balls > 0 or b.runs > 0 then perform krikbuzz.refuse('They have already faced a ball. Undo back to the start of their innings first.', 'conflict'); end if;
    delete from krikbuzz.batting where match_id = m_id and fixture = m.fixture and innings = m.innings and player_id = off;
  else
    update krikbuzz.batting set out_kind = 'retired hurt', out_text = 'retired hurt'
    where match_id = m_id and fixture = m.fixture and innings = m.innings and player_id = off;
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
declare m krikbuzz.matches;
begin
  m := krikbuzz.desk(m_id);
  if m.phase = 'finished' then perform krikbuzz.refuse('This match has already finished.', 'conflict'); end if;
  update krikbuzz.predictions set status = 'void' where match_id = m_id and status = 'open';
  update krikbuzz.matches set phase = 'finished', over_open = false, result = 'Match abandoned',
    resume = jsonb_build_object('phase', m.phase, 'over_open', m.over_open) where id = m_id;
  perform pg_notify('krikbuzz', jsonb_build_object('k', 'innings', 'm', m_id, 'fixture', m.fixture, 'innings', m.innings, 'result', 'Match abandoned')::text);
end $$;

-- Takes back an innings ended by hand, or an abandoned match. A ball that ended one is undone instead.
create function krikbuzz.reopen(m_id text) returns void
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches;
begin
  m := krikbuzz.desk(m_id);
  if m.resume is null or m.phase = 'live' then perform krikbuzz.refuse('There is nothing to reopen. Undo takes back the last ball.', 'conflict'); end if;
  if m.resume->>'phase' = 'live' then
    update krikbuzz.innings set done = false, result = null where match_id = m_id and fixture = m.fixture and innings = m.innings;
    delete from krikbuzz.summaries where match_id = m_id and fixture = m.fixture and innings = m.innings;
  end if;
  update krikbuzz.predictions set status = 'open' where match_id = m_id and status = 'void'
    and (fixture > m.fixture or (fixture = m.fixture and innings >= m.innings));
  update krikbuzz.matches set phase = m.resume->>'phase', over_open = (m.resume->>'over_open')::boolean, result = null, resume = null where id = m_id;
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
    select * into inn from krikbuzz.innings where match_id = m_id and fixture = m.fixture and innings = m.innings;
    if new_overs * 6 <= inn.legal_balls or new_overs < m.over_no then perform krikbuzz.refuse('More overs than that have been bowled. End the innings instead.', 'conflict'); end if;
  end if;
  if new_target is not null then
    if m.phase = 'innings_over' then
      if new_target < 1 then perform krikbuzz.refuse('The target must be at least 1.'); end if;
    elsif m.phase = 'live' and m.innings = 2 then
      if new_target <= inn.runs then perform krikbuzz.refuse('They already have that many runs.'); end if;
      update krikbuzz.innings set target = new_target where match_id = m_id and fixture = m.fixture and innings = 2;
    else
      perform krikbuzz.refuse('A target can be set once the first innings is over.', 'conflict');
    end if;
    update krikbuzz.matches set revised_target = new_target where id = m_id;
  end if;
  update krikbuzz.matches set overs = new_overs where id = m_id;
  update krikbuzz.predictions set status = 'void' where match_id = m_id and status = 'open' and over_no > new_overs;
end $$;

-- Takes back the latest ball. The state saved before it is put back, and a row of kind
-- 'undo' takes the next sequence number, so replay carries the correction too.
create function krikbuzz.undo_ball(m_id text, by_user uuid default null) returns jsonb
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches; old krikbuzz.matches; b krikbuzz.balls; u krikbuzz.balls; s jsonb; i krikbuzz.innings;
begin
  m := krikbuzz.desk(m_id);
  select * into b from krikbuzz.balls where match_id = m_id and kind = 'ball' and not undone order by seq desc limit 1;
  if not found then perform krikbuzz.refuse('There is no ball to undo.', 'conflict'); end if;
  if m.resume is not null then perform krikbuzz.refuse('Reopen the innings first, then undo.', 'conflict'); end if;
  select state into s from krikbuzz.ball_undo where match_id = m_id and seq = b.seq;
  if s is null then perform krikbuzz.refuse('That ball is too old to undo.', 'conflict'); end if;
  old := jsonb_populate_record(null::krikbuzz.matches, s->'match');
  i := jsonb_populate_record(null::krikbuzz.innings, s->'innings');

  delete from krikbuzz.batting where match_id = m_id and fixture = b.fixture and innings >= b.innings;
  delete from krikbuzz.bowling where match_id = m_id and fixture = b.fixture and innings >= b.innings;
  delete from krikbuzz.innings where match_id = m_id and fixture = b.fixture and innings > b.innings;
  insert into krikbuzz.batting select * from jsonb_populate_recordset(null::krikbuzz.batting, s->'batting');
  insert into krikbuzz.bowling select * from jsonb_populate_recordset(null::krikbuzz.bowling, s->'bowling');
  update krikbuzz.innings set runs = i.runs, wickets = i.wickets, legal_balls = i.legal_balls, extras = i.extras, done = false, result = null
  where match_id = m_id and fixture = b.fixture and innings = b.innings;
  update krikbuzz.matches set last_seq = m.last_seq + 1, innings = old.innings, phase = old.phase, over_no = old.over_no,
    over_legal = old.over_legal, over_runs = old.over_runs, over_open = old.over_open, striker = old.striker, non_striker = old.non_striker,
    bowler = old.bowler, last_bowler = old.last_bowler, free_hit = old.free_hit, result = null
  where id = m_id;

  if b.over_done then
    update krikbuzz.predictions set status = 'open', points = 0, actual_runs = null
    where match_id = m_id and fixture = b.fixture and innings = b.innings and over_no = b.over_no and status = 'scored';
  end if;
  if b.innings_done then
    update krikbuzz.predictions set status = 'open' where match_id = m_id and fixture = b.fixture and innings = b.innings and status = 'void' and over_no <= m.overs;
    delete from krikbuzz.summaries where match_id = m_id and fixture = b.fixture and innings >= b.innings;
  end if;

  update krikbuzz.balls set undone = true where match_id = m_id and seq = b.seq;
  -- The new row carries the corrected score, and no runs or wicket of its own.
  u := b;
  u.seq := m.last_seq + 1; u.kind := 'undo'; u.undoes := b.seq; u.undone := false; u.commentary := null; u.scored_by := by_user;
  u.runs_bat := 0; u.extras := 0; u.extra_type := null; u.legal := false;
  u.is_wicket := false; u.wicket_kind := null; u.fielder_name := null; u.out_player := null; u.out_name := null;
  u.score_runs := i.runs; u.score_wickets := i.wickets; u.score_legal := i.legal_balls; u.over_done := false; u.innings_done := false;
  u.bowled_at := clock_timestamp();
  insert into krikbuzz.balls select (u).*;
  perform pg_notify('krikbuzz', jsonb_build_object('k', 'ball', 'm', m_id, 'b', krikbuzz.ball_json(u))::text);
  return krikbuzz.ball_json(u);
end $$;

-- Changes what is written about a ball, never what it scored.
create function krikbuzz.edit_ball(m_id text, s bigint, p jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare b krikbuzz.balls;
begin
  perform krikbuzz.desk(m_id);
  update krikbuzz.balls set
    commentary = case when p ? 'commentary' then nullif(trim(p->>'commentary'), '') else commentary end,
    commentary_source = case when nullif(trim(p->>'commentary'), '') is not null then 'scorer' when p ? 'commentary' then 'ai' else commentary_source end,
    shot_angle = case when p ? 'angle' then (p->>'angle')::int else shot_angle end,
    shot_distance = case when p ? 'distance' then (p->>'distance')::int else shot_distance end,
    length = case when p ? 'length' then p->>'length' else length end,
    speed_kph = case when p ? 'speed' then (p->>'speed')::int else speed_kph end
  where match_id = m_id and seq = s and kind = 'ball' and not undone returning * into b;
  if not found then perform krikbuzz.refuse('That ball isn''t in the match any more.', 'missing'); end if;
  perform pg_notify('krikbuzz', jsonb_build_object('k', 'edit', 'm', m_id, 'b', krikbuzz.ball_json(b))::text);
  return krikbuzz.ball_json(b);
end $$;

-- The only way in from the desk. One press is one transaction: the change, its audit line
-- and its id commit together, so a press that is sent twice does nothing the second time.
-- `after` is the last sequence number the scorer had seen when they pressed.
create function krikbuzz.act(m_id text, a jsonb, by_user uuid) returns boolean
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches; b jsonb; note text; kind text := a->>'kind';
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
    when 'undo' then
      b := krikbuzz.undo_ball(m_id, by_user);
      note := 'Took back ball ' || (b->>'overText') || ', ' || (b->'bowler'->>'name') || ' to ' || (b->'batter'->>'name');
    when 'bowler' then perform krikbuzz.set_bowler(m_id, a->>'player');
    when 'swap' then perform krikbuzz.swap_strike(m_id);
    when 'batter' then
      perform krikbuzz.change_batter(m_id, a->>'out', a->>'in', coalesce((a->>'mistake')::boolean, false));
      note := (select name from krikbuzz.players where id = a->>'out') || case when (a->>'mistake')::boolean then ' replaced by ' else ' retired hurt, replaced by ' end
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
    insert into krikbuzz.audit (user_id, user_name, action, match_id, detail) values (by_user, coalesce(who, 'System'), kind, m_id, note);
  end if;
  if kind not in ('ball', 'undo') then perform krikbuzz.changed(m_id); end if;
  return true;
end $$;

-- Everything the desk shows, read in one statement so its parts always agree. It carries the
-- last `recent` balls: two overs after each press, the whole innings when the desk opens.
create function krikbuzz.desk_json(m_id text, recent int default 12) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id, 'title', m.title, 'venue', m.venue, 'mode', m.mode, 'practice', m.practice, 'startsAt', m.starts_at, 'archived', m.archived,
    'overs', m.overs, 'bowlerLimit', krikbuzz.bowler_balls(m) / 6, 'revised', m.revised_target is not null,
    'phase', m.phase, 'seq', m.last_seq, 'result', m.result, 'canReopen', m.resume is not null,
    'home', coalesce(m.home_team, i.batting_team), 'away', coalesce(m.away_team, i.bowling_team),
    'toss', case when m.toss_winner is not null then jsonb_build_object('winner', m.toss_winner, 'choice', m.toss_choice) end,
    'innings', m.innings, 'batting', i.batting_team, 'bowling', i.bowling_team,
    'striker', m.striker, 'nonStriker', m.non_striker, 'bowler', m.bowler, 'lastBowler', m.last_bowler, 'freeHit', m.free_hit,
    'over', jsonb_build_object('no', m.over_no, 'legal', m.over_legal, 'runs', m.over_runs, 'open', m.over_open),
    'score', jsonb_build_object('runs', coalesce(i.runs, 0), 'wickets', coalesce(i.wickets, 0), 'legalBalls', coalesce(i.legal_balls, 0),
      'extras', coalesce(i.extras, 0), 'target', i.target))
  || jsonb_build_object(
    'first', (select jsonb_build_object('team', f.batting_team, 'runs', f.runs, 'wickets', f.wickets, 'legalBalls', f.legal_balls)
      from krikbuzz.innings f where f.match_id = m.id and f.fixture = m.fixture and f.innings = 1 and f.done),
    'teams', (select jsonb_object_agg(t.id, jsonb_build_object('id', t.id, 'name', t.name, 'short', t.short, 'colour', t.colour))
      from krikbuzz.teams t where t.id in (m.home_team, m.away_team, i.batting_team, i.bowling_team)),
    'squads', (select jsonb_object_agg(t.id, (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role, 'style', p.bowl_style,
          'captain', coalesce(l.captain, false), 'keeper', coalesce(l.keeper, p.role = 'wk')) order by s.spot), '[]')
        from krikbuzz.side(m.id, t.id) s join krikbuzz.players p on p.id = s.player_id
        left join krikbuzz.lineups l on l.match_id = m.id and l.player_id = p.id))
      from krikbuzz.teams t where t.id in (m.home_team, m.away_team, i.batting_team, i.bowling_team)),
    'batters', (select coalesce(jsonb_agg(jsonb_build_object('id', b.player_id, 'runs', b.runs, 'balls', b.balls, 'fours', b.fours, 'sixes', b.sixes,
        'out', b.out_text, 'outKind', b.out_kind) order by b.position), '[]')
      from krikbuzz.batting b where b.match_id = m.id and b.fixture = m.fixture and b.innings = m.innings),
    'bowlers', (select coalesce(jsonb_agg(jsonb_build_object('id', w.player_id, 'legalBalls', w.legal_balls, 'runs', w.runs, 'wickets', w.wickets,
        'wides', w.wides, 'noBalls', w.no_balls, 'maidens', w.maidens) order by w.position), '[]')
      from krikbuzz.bowling w where w.match_id = m.id and w.fixture = m.fixture and w.innings = m.innings),
    'balls', (select coalesce(jsonb_agg(krikbuzz.ball_json(x) order by x.seq), '[]')
      from (select * from krikbuzz.balls z where z.match_id = m.id and z.fixture = m.fixture and z.innings = m.innings and z.kind = 'ball' and not z.undone
        order by z.seq desc limit recent) x))
  from krikbuzz.matches m
  left join krikbuzz.innings i on i.match_id = m.id and i.fixture = m.fixture and i.innings = m.innings
  where m.id = m_id
$$;

create or replace function krikbuzz.next_over(m krikbuzz.matches, out fixture int, out innings int, out started int)
language sql immutable set search_path = '' as $$
  select case when m.phase in ('match_over', 'scheduled') then m.fixture + 1 else m.fixture end,
    case m.phase when 'live' then m.innings when 'innings_over' then 2 when 'finished' then 3 else 1 end,
    case when m.phase = 'live' then m.over_no else 0 end
$$;

create or replace function krikbuzz.predict(m_id text, u uuid, inn int, ov int, guess text) returns text
language plpgsql set search_path = '' as $$
declare m krikbuzz.matches; n record; locked int;
begin
  select * into m from krikbuzz.matches where id = m_id for share;
  if not found then return 'no_match'; end if;
  if ov < 1 or ov > m.overs then return 'invalid'; end if;
  select * into n from krikbuzz.next_over(m);
  select lock_over into locked from krikbuzz.innings where match_id = m_id and fixture = n.fixture and innings = inn;
  if inn < n.innings or (inn = n.innings and ov <= n.started) or ov <= coalesce(locked, 0) then return 'locked'; end if;
  insert into krikbuzz.predictions (match_id, fixture, innings, over_no, user_id, bucket)
  values (m_id, n.fixture, inn, ov, u, guess) on conflict do nothing;
  return case when found then 'ok' else 'duplicate' end;
end $$;

-- Matches scored by a person are kept for good. Only the endless demo is trimmed.
create or replace function krikbuzz.prune() returns void
language sql set search_path = '' as $$
  delete from krikbuzz.balls b using krikbuzz.matches m where m.id = b.match_id and m.mode = 'auto' and b.bowled_at < now() - interval '36 hours';
  delete from krikbuzz.rate_events where at < now() - interval '1 hour';
  delete from krikbuzz.chat where created_at < now() - interval '7 days';
  delete from krikbuzz.chat_blocked where at < now() - interval '7 days';
  delete from krikbuzz.ask_log where at < now() - interval '14 days';
  delete from krikbuzz.ai_stats where hour < now() - interval '14 days';
  delete from krikbuzz.audit where at < now() - interval '90 days';
  delete from krikbuzz.desk_actions where at < now() - interval '3 days';
  delete from krikbuzz.ball_undo u using krikbuzz.balls b where b.match_id = u.match_id and b.seq = u.seq and b.bowled_at < now() - interval '3 days';
  delete from krikbuzz.presence where at < now() - interval '1 hour';
  -- Practice matches, and matches made with a public test login, are tidied away after two days.
  update krikbuzz.matches m set archived = true where m.mode = 'manual' and not m.archived and m.created_at < now() - interval '2 days'
    and (m.practice or exists (select 1 from krikbuzz.users u where u.id = m.created_by and u.shared));
  delete from krikbuzz.batting b using krikbuzz.innings i, krikbuzz.matches m
    where m.id = i.match_id and m.mode = 'auto' and (b.match_id, b.fixture, b.innings) = (i.match_id, i.fixture, i.innings) and i.started_at < now() - interval '7 days';
  delete from krikbuzz.bowling b using krikbuzz.innings i, krikbuzz.matches m
    where m.id = i.match_id and m.mode = 'auto' and (b.match_id, b.fixture, b.innings) = (i.match_id, i.fixture, i.innings) and i.started_at < now() - interval '7 days';
  delete from krikbuzz.push_subscriptions s using krikbuzz.matches m where m.id = s.match_id and s.until_fixture < m.fixture;
$$;

revoke execute on all functions in schema krikbuzz from public;
