-- Supabase only: a login for the website that can reach the cricket tables and nothing else in the project.
-- Whoever deploys gives it a password by hand, so none is ever written in this repository:
--   alter role krikbuzz_app login password '...';
-- Row level security keeps everybody else out of these tables. This role is the one that may pass.
create role krikbuzz_app nologin bypassrls;
grant usage on schema krikbuzz to krikbuzz_app;
grant select, insert, update, delete on all tables in schema krikbuzz to krikbuzz_app;
grant usage on all sequences in schema krikbuzz to krikbuzz_app;
grant execute on all routines in schema krikbuzz to krikbuzz_app;
alter default privileges in schema krikbuzz grant select, insert, update, delete on tables to krikbuzz_app;
alter default privileges in schema krikbuzz grant usage on sequences to krikbuzz_app;
alter default privileges in schema krikbuzz grant execute on routines to krikbuzz_app;

-- Only the owner of the database may call the internet from it, so these two run as the owner.
alter function krikbuzz.wicket_hook() security definer;
alter function krikbuzz.call_site(text, jsonb) security definer;
