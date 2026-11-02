-- The first real Muse import showed 120 days was too strict (354 jobs dropped to 48).
-- Move connections still on the original defaults to 180 days and 25 pages (it stops early on old pages).
update api_connections
   set config = config || '{"maxAgeDays": 180, "maxPages": 25}'::jsonb, updated_at = now()
 where provider = 'themuse'
   and coalesce((config->>'maxAgeDays')::int, 120) = 120
   and coalesce((config->>'maxPages')::int, 10) = 10;
