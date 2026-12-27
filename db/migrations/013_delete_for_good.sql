-- Deleting for good: an archived match, a team, or an account with what it made.

-- The demo's four teams say so themselves. Going by "nobody made it" would add every team whose maker has left.
alter table krikbuzz.teams
  add column built_in boolean not null default false,
  -- Off its maker's list, and here only because a scorecard still needs its name.
  add column retired boolean not null default false;
update krikbuzz.teams set built_in = true where created_by is null;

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
