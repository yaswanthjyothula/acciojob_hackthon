-- Krikbuzz Live schema. Lives in its own schema so it can share a database safely.
create schema if not exists krikbuzz;

create table krikbuzz.config (
  key text primary key,
  value text not null
);

create table krikbuzz.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  name text not null check (char_length(name) between 1 and 40),
  password_hash text not null,
  role text not null default 'fan' check (role in ('fan', 'admin')),
  created_at timestamptz not null default now()
);

create table krikbuzz.teams (
  id text primary key,
  name text not null,
  short text not null,
  colour text not null
);

create table krikbuzz.players (
  id text primary key,
  team_id text not null references krikbuzz.teams (id),
  name text not null,
  bat_order int not null,
  role text not null check (role in ('bat', 'wk', 'ar', 'bowl')),
  bat_skill int not null,
  bowl_skill int not null default 0,
  bowl_style text check (bowl_style in ('pace', 'spin')),
  unique (team_id, bat_order)
);

-- One row per match id. 'demo' loops through fixtures forever.
create table krikbuzz.matches (
  id text primary key,
  title text not null,
  overs int not null default 20,
  ball_interval_ms int not null default 2500,
  next_ball_at timestamptz not null default now(),
  last_seq bigint not null default 0,      -- gapless: only ever changed under this row's lock
  fixture int not null default 0,
  fixture_start_seq bigint not null default 1,
  innings int not null default 0,
  phase text not null default 'match_over' check (phase in ('live', 'innings_over', 'match_over')),
  over_no int not null default 0,          -- the over that has started, 1-based
  over_legal int not null default 0,       -- legal balls bowled in that over
  over_runs int not null default 0,
  over_open boolean not null default false,
  striker text references krikbuzz.players (id),
  non_striker text references krikbuzz.players (id),
  bowler text references krikbuzz.players (id),
  last_bowler text references krikbuzz.players (id),
  result text
);

create table krikbuzz.innings (
  match_id text not null references krikbuzz.matches (id),
  fixture int not null,
  innings int not null,
  batting_team text not null references krikbuzz.teams (id),
  bowling_team text not null references krikbuzz.teams (id),
  runs int not null default 0,
  wickets int not null default 0,
  legal_balls int not null default 0,
  extras int not null default 0,
  target int,
  done boolean not null default false,
  result text,
  started_at timestamptz not null default now(),
  primary key (match_id, fixture, innings)
);

create table krikbuzz.batting (
  match_id text not null,
  fixture int not null,
  innings int not null,
  player_id text not null references krikbuzz.players (id),
  position int not null,
  runs int not null default 0,
  balls int not null default 0,
  fours int not null default 0,
  sixes int not null default 0,
  out_kind text,
  out_text text,
  primary key (match_id, fixture, innings, player_id)
);

create table krikbuzz.bowling (
  match_id text not null,
  fixture int not null,
  innings int not null,
  player_id text not null references krikbuzz.players (id),
  position int not null,
  legal_balls int not null default 0,
  runs int not null default 0,
  wickets int not null default 0,
  wides int not null default 0,
  no_balls int not null default 0,
  primary key (match_id, fixture, innings, player_id)
);

create table krikbuzz.balls (
  match_id text not null references krikbuzz.matches (id),
  seq bigint not null,
  fixture int not null,
  innings int not null,
  over_no int not null,
  ball_no int not null,                    -- legal balls in the over after this delivery
  legal boolean not null,
  striker text not null,
  striker_name text not null,
  striker_runs int not null,
  striker_balls int not null,
  non_striker text not null,
  non_striker_name text not null,
  bowler text not null,
  bowler_name text not null,
  bowler_wickets int not null,
  bowler_runs int not null,
  runs_bat int not null,
  extras int not null,
  extra_type text check (extra_type in ('wide', 'noball', 'bye', 'legbye')),
  is_wicket boolean not null default false,
  wicket_kind text,
  fielder_name text,
  score_runs int not null,
  score_wickets int not null,
  score_legal int not null,
  target int,
  batting_short text not null,
  bowling_short text not null,
  speed_kph int not null,
  length text not null,
  shot_angle int not null,                 -- degrees, 0 is straight back past the bowler
  shot_distance int not null,              -- metres
  over_done boolean not null default false,
  innings_done boolean not null default false,
  commentary text,
  commentary_claimed_at timestamptz,
  bowled_at timestamptz not null default clock_timestamp(),
  primary key (match_id, seq)
);
create index balls_innings on krikbuzz.balls (match_id, fixture, innings, over_no);
create index balls_time on krikbuzz.balls (bowled_at);

create table krikbuzz.predictions (
  id bigint generated always as identity primary key,
  match_id text not null references krikbuzz.matches (id),
  fixture int not null,
  innings int not null check (innings in (1, 2)),
  over_no int not null check (over_no > 0),
  user_id uuid not null references krikbuzz.users (id) on delete cascade,
  bucket text not null check (bucket in ('0-5', '6-10', '11+')),
  status text not null default 'open' check (status in ('open', 'scored', 'void')),
  actual_runs int,
  points int not null default 0,
  created_at timestamptz not null default now(),
  -- the database, not the API, is what makes a double prediction impossible
  unique (match_id, fixture, innings, over_no, user_id)
);
create index predictions_board on krikbuzz.predictions (match_id, fixture, user_id);

create table krikbuzz.chat (
  id bigint generated always as identity primary key,
  match_id text not null references krikbuzz.matches (id),
  user_id uuid not null references krikbuzz.users (id) on delete cascade,
  user_name text not null,
  text text not null check (char_length(text) between 1 and 280),
  created_at timestamptz not null default now()
);
create index chat_recent on krikbuzz.chat (match_id, id desc);

create table krikbuzz.rate_events (
  bucket text not null,
  at timestamptz not null default clock_timestamp()
);
create index rate_events_bucket on krikbuzz.rate_events (bucket, at);

create table krikbuzz.summaries (
  match_id text not null,
  fixture int not null,
  innings int not null,
  headline text,
  highlights jsonb,
  source text,
  claimed_at timestamptz,
  primary key (match_id, fixture, innings)
);

create table krikbuzz.push_subscriptions (
  endpoint text primary key,
  p256dh text not null,
  auth text not null,
  match_id text not null references krikbuzz.matches (id),
  until_fixture int not null,
  created_at timestamptz not null default now()
);

-- Nothing here is reachable through Supabase's public API: the schema is not
-- exposed, public roles have no grants, and RLS is on with no policies.
revoke all on schema krikbuzz from public;
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'krikbuzz' loop
    execute format('alter table krikbuzz.%I enable row level security', t);
  end loop;
end $$;
