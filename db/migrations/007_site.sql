-- What the public pages and Studio's Inbox and Connections need.

-- Demo bookings, questions, security reports and forgotten passwords.
create table krikbuzz.requests (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null check (kind in ('demo', 'support', 'report', 'reset')),
  name text not null default '', email text not null, detail jsonb not null default '{}',
  slot timestamptz,                       -- the time asked for in a demo booking
  done boolean not null default false
);
-- Two people can't book the same half hour, even if they press the button together.
create unique index requests_slot on krikbuzz.requests (slot) where kind = 'demo' and not done;
create index requests_open on krikbuzz.requests (done, id desc);

-- No row means no emails.
create table krikbuzz.email_choices (
  email text primary key, product boolean not null, changelog boolean not null, at timestamptz not null default now()
);

-- Only a hash of the key is kept, so a stolen backup can't be used to log in.
create table krikbuzz.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references krikbuzz.users (id) on delete cascade,
  name text not null, start text not null, hash text not null unique,
  created_at timestamptz not null default now(), used_at timestamptz
);
create index api_keys_user on krikbuzz.api_keys (user_id);

create table krikbuzz.hooks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references krikbuzz.users (id) on delete cascade,
  kind text not null check (kind in ('webhook', 'slack', 'discord', 'zapier')),
  url text not null, secret text not null,
  match_id text references krikbuzz.matches (id) on delete cascade,   -- null: every match this person made
  events text[] not null,
  created_at timestamptz not null default now()
);
create index hooks_user on krikbuzz.hooks (user_id);
create table krikbuzz.deliveries (
  id bigint generated always as identity primary key,
  hook_id uuid not null references krikbuzz.hooks (id) on delete cascade,
  event text not null, match_id text, seq bigint,
  at timestamptz not null default clock_timestamp(),
  state text not null default 'waiting' check (state in ('waiting', 'sent', 'failed')),
  tries int not null default 0, next_try timestamptz not null default clock_timestamp(),
  code int, ms int, answer text
);
create index deliveries_due on krikbuzz.deliveries (next_try) where state = 'waiting';
create index deliveries_hook on krikbuzz.deliveries (hook_id, id desc);

-- One row for each check of the whole site. The database writes the row first and the site fills
-- it in, so a site that is down leaves the gap that shows it.
create table krikbuzz.checks (
  at timestamptz primary key default clock_timestamp(),
  feed boolean not null, web_ms int, api_ms int, db_ms int, hooks boolean
);

-- Logging in with Google or GitHub, and the codes from an authenticator app.
alter table krikbuzz.users
  add column linked text[] not null default '{}',
  add column totp_secret text,
  add column totp_on boolean not null default false,
  add column totp_used bigint not null default 0,        -- the last half minute a code was used in, so none works twice
  add column recovery text[] not null default '{}';      -- hashes, and each is removed when it is used

do $$
declare t text;
begin
  foreach t in array array['requests', 'email_choices', 'api_keys', 'hooks', 'deliveries', 'checks'] loop
    execute format('alter table krikbuzz.%I enable row level security', t);
  end loop;
end $$;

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
  for each row when (new.mode = 'manual' and old.phase is distinct from new.phase and new.phase in ('innings_over', 'finished')) execute function krikbuzz.phase_event();

-- Starts a check. Anything the database can see for itself is written now.
create function krikbuzz.start_check() returns timestamptz
language sql set search_path = '' as $$
  insert into krikbuzz.checks (feed) values (exists (select 1 from krikbuzz.balls where match_id = 'demo' and bowled_at > clock_timestamp() - interval '6 seconds')) returning at;
$$;

create function krikbuzz.prune_site() returns void
language sql set search_path = '' as $$
  delete from krikbuzz.deliveries where at < now() - interval '14 days';
  delete from krikbuzz.checks where at < now() - interval '90 days';
  delete from krikbuzz.requests where at < now() - interval '180 days';
  -- Anyone can use the public test logins, so what they connect is cleared after two days.
  delete from krikbuzz.hooks h using krikbuzz.users u where u.id = h.user_id and u.shared and h.created_at < now() - interval '2 days';
  delete from krikbuzz.api_keys k using krikbuzz.users u where u.id = k.user_id and u.shared and k.created_at < now() - interval '2 days';
$$;

revoke execute on all functions in schema krikbuzz from public;
