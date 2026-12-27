-- An AI line is only as good as its facts. When the scorer changes where a ball went, how fast or how
-- full it was, the old line is cleared and the model writes a new one. A scorer's own words stay.
create or replace function krikbuzz.edit_ball(m_id text, s bigint, p jsonb) returns jsonb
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
  perform pg_notify('krikbuzz', jsonb_build_object('k', 'edit', 'm', m_id, 'b', krikbuzz.ball_json(b))::text);
  return krikbuzz.ball_json(b);
end $$;
