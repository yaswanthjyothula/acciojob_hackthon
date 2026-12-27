-- The demo is the live match and two public logins, so nobody has to book one.
delete from krikbuzz.requests where kind = 'demo';
alter table krikbuzz.requests drop column slot;
alter table krikbuzz.requests drop constraint requests_kind_check;
alter table krikbuzz.requests add constraint requests_kind_check check (kind in ('support', 'report', 'reset'));
