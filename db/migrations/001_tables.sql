-- Every table. They live in a schema of their own, so another app can share the database.
create schema if not exists krikbuzz;

-- The keys that sign logins and internal calls, and the address of the site.
create table krikbuzz.config (
  key text primary key,
  value text not null
);

-- People ------------------------------------------------------------------------------------------
create table krikbuzz.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  name text not null check (char_length(name) between 1 and 40),
  password_hash text not null,
  role text not null default 'fan' check (role in ('fan', 'admin', 'owner')),
  session_version int not null default 1,       -- raised to log every device out
  shared boolean not null default false,        -- a public test login: its password can't be changed
  muted_until timestamptz,
  linked text[] not null default '{}',          -- the services this account can log in with
  totp_secret text,                             -- two-step login, with an authenticator app
  totp_on boolean not null default false,
  totp_used bigint not null default 0,          -- the last half minute a code was used in, so none works twice
  recovery text[] not null default '{}',        -- hashes, and each is removed when it is used
  created_at timestamptz not null default now()
);

-- Only a hash of the key is kept, so a stolen backup can't be used to log in.
create table krikbuzz.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references krikbuzz.users (id) on delete cascade,
  name text not null,
  start text not null,
  hash text not null unique,
  created_at timestamptz not null default now(),
  used_at timestamptz
);
create index api_keys_user on krikbuzz.api_keys (user_id);

-- No row means no emails.
create table krikbuzz.email_choices (
  email text primary key,
  product boolean not null,
  changelog boolean not null,
  at timestamptz not null default now()
);

-- Questions, security reports and forgotten passwords. They arrive in Studio's Inbox.
create table krikbuzz.requests (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null check (kind in ('support', 'report', 'reset')),
  name text not null default '',
  email text not null,
  detail jsonb not null default '{}',
  done boolean not null default false
);
create index requests_open on krikbuzz.requests (done, id desc);

-- Teams and matches -------------------------------------------------------------------------------
create table krikbuzz.teams (
  id text primary key,
  name text not null,
  short text not null,
  colour text not null,
  built_in boolean not null default false,      -- one of the demo's own teams
  retired boolean not null default false,       -- off its maker's list, and here only because a scorecard needs its name
  created_by uuid references krikbuzz.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table krikbuzz.players (
  id text primary key,
  team_id text not null references krikbuzz.teams (id),
  name text not null,
  bat_order int,
  role text not null check (role in ('bat', 'wk', 'ar', 'bowl')),
  bat_skill int not null,
  bowl_skill int not null default 0,
  bowl_style text check (bowl_style in ('pace', 'spin')),
  active boolean not null default true,         -- a player who has played is retired, never deleted
  constraint players_order unique (team_id, bat_order) deferrable initially deferred
);

create table krikbuzz.matches (
  id text primary key,
  title text not null,
  venue text not null default '',
  mode text not null default 'auto' check (mode in ('auto', 'manual')),   -- auto: the simulator bowls
  practice boolean not null default false,      -- never listed for fans
  archived boolean not null default false,
  -- A match works for whoever has its link. An admin decides what goes on the public list.
  listing text not null default 'public' check (listing in ('link', 'asked', 'public')),
  starts_at timestamptz,
  created_by uuid references krikbuzz.users (id) on delete set null,
  created_at timestamptz not null default now(),

  overs int not null default 20,
  bowler_limit int,                             -- overs per bowler. Null means a fifth of the innings
  revised_target int,                           -- set by the scorer after rain
  home_team text references krikbuzz.teams (id),
  away_team text references krikbuzz.teams (id),
  toss_winner text references krikbuzz.teams (id),
  toss_choice text check (toss_choice in ('bat', 'bowl')),

  phase text not null default 'match_over' check (phase in ('scheduled', 'live', 'innings_over', 'match_over', 'finished')),
  fixture int not null default 0,               -- the demo plays one after another. Any other match has only one
  fixture_start_seq bigint not null default 1,
  innings int not null default 0,
  over_no int not null default 0,               -- the over that has started, counted from 1
  over_legal int not null default 0,            -- legal balls bowled in that over
  over_runs int not null default 0,
  over_open boolean not null default false,
  striker text references krikbuzz.players (id),
  non_striker text references krikbuzz.players (id),
  bowler text references krikbuzz.players (id),
  last_bowler text references krikbuzz.players (id),
  free_hit boolean not null default false,
  resume jsonb,                                 -- where to go back to if an innings was ended by hand
  result text,

  last_seq bigint not null default 0,           -- the latest ball. No gaps: it only changes under this row's lock
  ball_interval_ms int not null default 2500,   -- the simulator's clock
  next_ball_at timestamptz not null default now()
);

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

-- The scorecard -----------------------------------------------------------------------------------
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
  lock_over int not null default 0,             -- overs up to this one are closed to predictions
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
  maidens int not null default 0,
  primary key (match_id, fixture, innings, player_id)
);

-- Every delivery, numbered. None is ever deleted: a correction is a new row of kind 'undo' with the next number,
-- which is how a fan who was offline hears about it.
create table krikbuzz.balls (
  match_id text not null references krikbuzz.matches (id),
  seq bigint not null,
  kind text not null default 'ball' check (kind in ('ball', 'undo')),
  undoes bigint,
  undone boolean not null default false,
  fixture int not null,
  innings int not null,
  over_no int not null,
  ball_no int not null,                         -- legal balls in the over after this delivery
  legal boolean not null,
  -- Names and running totals are copied here, so a ball can be sent to fans without looking anything up.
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
  out_player text,
  out_name text,
  free_hit boolean not null default false,
  score_runs int not null,
  score_wickets int not null,
  score_legal int not null,
  target int,
  batting_short text not null,
  bowling_short text not null,
  -- A scorer may not know these four. Unknown is stored as unknown, never as a guess.
  speed_kph int,
  length text,
  shot_angle int,                               -- degrees, 0 is straight back past the bowler
  shot_distance int,                            -- metres
  over_done boolean not null default false,
  innings_done boolean not null default false,
  commentary text,
  commentary_source text not null default 'ai' check (commentary_source in ('ai', 'scorer')),
  commentary_claimed_at timestamptz,            -- which server is writing the line, so only one does
  scored_by uuid references krikbuzz.users (id) on delete set null,
  bowled_at timestamptz not null default clock_timestamp(),
  primary key (match_id, seq)
);
create index balls_innings on krikbuzz.balls (match_id, fixture, innings, over_no);
create index balls_time on krikbuzz.balls (bowled_at);

-- What the match looked like before each ball, for undo.
create table krikbuzz.ball_undo (
  match_id text not null,
  seq bigint not null,
  state jsonb not null,
  primary key (match_id, seq)
);

-- Every press at the desk carries an id. The same press sent twice, on a bad network, counts once.
create table krikbuzz.desk_actions (
  match_id text not null references krikbuzz.matches (id) on delete cascade,
  id uuid not null,
  at timestamptz not null default clock_timestamp(),
  primary key (match_id, id)
);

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

-- Fans --------------------------------------------------------------------------------------------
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
  -- The database, not the API, is what makes a double prediction impossible.
  unique (match_id, fixture, innings, over_no, user_id)
);
create index predictions_board on krikbuzz.predictions (match_id, fixture, user_id);

create table krikbuzz.chat (
  id bigint generated always as identity primary key,
  match_id text not null references krikbuzz.matches (id),
  user_id uuid not null references krikbuzz.users (id) on delete cascade,
  user_name text not null,
  text text not null check (char_length(text) between 1 and 280),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index chat_recent on krikbuzz.chat (match_id, id desc);

create table krikbuzz.chat_blocked (
  id bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  match_id text not null,
  user_id uuid references krikbuzz.users (id) on delete cascade,
  user_name text not null,
  text text not null,
  caught_by text not null check (caught_by in ('rules', 'ai'))
);

create table krikbuzz.ask_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  match_id text not null,
  question text not null,
  answer text not null,
  refused boolean not null,
  source text not null,
  ms int not null
);

-- One phone can follow the wickets of more than one match.
create table krikbuzz.push_subscriptions (
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  match_id text not null references krikbuzz.matches (id),
  until_fixture int not null,
  created_at timestamptz not null default now(),
  primary key (endpoint, match_id)
);

create table krikbuzz.rate_events (
  bucket text not null,
  at timestamptz not null default clock_timestamp()
);
create index rate_events_bucket on krikbuzz.rate_events (bucket, at);

-- Other software ----------------------------------------------------------------------------------
create table krikbuzz.hooks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references krikbuzz.users (id) on delete cascade,
  kind text not null check (kind in ('webhook', 'slack', 'discord', 'zapier')),
  url text not null,
  secret text not null,
  match_id text references krikbuzz.matches (id) on delete cascade,   -- null: every match this person made
  events text[] not null,
  created_at timestamptz not null default now()
);
create index hooks_user on krikbuzz.hooks (user_id);

create table krikbuzz.deliveries (
  id bigint generated always as identity primary key,
  hook_id uuid not null references krikbuzz.hooks (id) on delete cascade,
  event text not null,
  match_id text,
  seq bigint,
  at timestamptz not null default clock_timestamp(),
  state text not null default 'waiting' check (state in ('waiting', 'sent', 'failed')),
  tries int not null default 0,
  next_try timestamptz not null default clock_timestamp(),
  code int,
  ms int,
  answer text
);
create index deliveries_due on krikbuzz.deliveries (next_try) where state = 'waiting';
create index deliveries_hook on krikbuzz.deliveries (hook_id, id desc);

-- Running the site --------------------------------------------------------------------------------
-- What the server instances tell each other. Supabase's free plan lets 15 of them listen at a time, and a busy site
-- can have more, so everything announced is also written down for five minutes. An instance that can't listen reads it.
create table krikbuzz.announcements (
  id bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  event jsonb not null
);
create index announcements_at on krikbuzz.announcements (at);

-- How many fans each instance is serving. A row not refreshed for 30 seconds no longer counts.
create table krikbuzz.presence (
  instance uuid not null,
  match_id text not null references krikbuzz.matches (id) on delete cascade,
  fans int not null,
  at timestamptz not null default clock_timestamp(),
  primary key (instance, match_id)
);

create table krikbuzz.ai_stats (
  hour timestamptz not null,
  feature text not null,
  calls int not null default 0,
  failed int not null default 0,
  rejected int not null default 0,
  ms bigint not null default 0,
  primary key (hour, feature)
);

-- One row for each check of the whole site. The database writes the row first and the site fills it in,
-- so a site that is down leaves the gap that shows it.
create table krikbuzz.checks (
  at timestamptz primary key default clock_timestamp(),
  feed boolean not null,
  web_ms int,
  api_ms int,
  db_ms int,
  hooks boolean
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

-- Nothing here can be reached through Supabase's public API: the schema isn't exposed, public roles have
-- no grants, and row level security is on with no policies.
revoke all on schema krikbuzz from public;
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'krikbuzz' loop
    execute format('alter table krikbuzz.%I enable row level security', t);
  end loop;
end $$;
