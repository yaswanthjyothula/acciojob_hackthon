-- Anyone can run a real match, not only an admin. Its link works for whoever has it.
-- The public list is different, because strangers land there: an admin decides what goes on it.
alter table krikbuzz.matches
  add column listing text not null default 'public' check (listing in ('link', 'asked', 'public'));
