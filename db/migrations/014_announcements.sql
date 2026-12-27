-- Supabase's free plan lets 15 server instances listen at a time. A busy site can have more, and chat and results
-- passed the others by. So everything announced is now also written down for five minutes, and an instance that
-- couldn't hear it reads it here.
create table krikbuzz.announcements (
  id bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  event jsonb not null
);
create index announcements_at on krikbuzz.announcements (at);
alter table krikbuzz.announcements enable row level security;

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
revoke execute on function krikbuzz.announce(text) from public;

-- Every function that announced something itself now does it through that one. Nothing else in them changes.
do $$
declare f oid;
begin
  foreach f in array (
    select array_agg(oid) from pg_proc
    where pronamespace = 'krikbuzz'::regnamespace and proname <> 'announce' and prosrc like '%pg_notify(''krikbuzz'', %')
  loop
    execute replace(pg_get_functiondef(f), 'pg_notify(''krikbuzz'', ', 'krikbuzz.announce(');
  end loop;
end $$;
