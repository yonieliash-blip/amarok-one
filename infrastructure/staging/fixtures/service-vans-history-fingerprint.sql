-- Fixture only: compare all existing public table rows, excluding migration
-- metadata (checked independently) and the six new service van fields.
BEGIN READ ONLY;
SET LOCAL search_path = public, pg_catalog;
SET LOCAL TimeZone = 'UTC';
SELECT format(
  'SELECT %L || ''|'' || count(*) || ''|'' || md5(coalesce(string_agg(md5((to_jsonb(t) %s)::text), '''' ORDER BY (to_jsonb(t) %s)::text), '''')) FROM %I.%I t;',
  tablename,
  CASE WHEN tablename='inventory_locations' THEN '- ARRAY[''vehicleModel'',''licensePlate'',''inspectionExpiresAt'',''lastServiceAt'',''lastServiceKm'',''serviceVanTools'']' ELSE '' END,
  CASE WHEN tablename='inventory_locations' THEN '- ARRAY[''vehicleModel'',''licensePlate'',''inspectionExpiresAt'',''lastServiceAt'',''lastServiceKm'',''serviceVanTools'']' ELSE '' END,
  schemaname,tablename)
FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'
\gexec
ROLLBACK;
