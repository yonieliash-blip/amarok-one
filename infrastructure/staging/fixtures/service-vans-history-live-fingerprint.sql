-- Guarded migration only. Run under the verified DB identity with read-only
-- psql. All output is retained on the Staging host in mode-600 files.
-- Compare every old public table row (including rolled-back migration rows)
-- and every public sequence's current state. No application values are logged.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = public, pg_catalog;
SET LOCAL TimeZone = 'UTC';
SET LOCAL row_security = off;
SELECT format(
  'SELECT jsonb_build_array(''table'', %L, count(*), encode(sha256(convert_to(coalesce(string_agg(h, '''' ORDER BY h COLLATE "C"), ''''), ''UTF8'')), ''hex'')) FROM (SELECT encode(sha256(convert_to((to_jsonb(t) %s)::text, ''UTF8'')), ''hex'') AS h FROM ONLY %I.%I t %s) hashed;',
  c.relname,
  CASE WHEN c.relname='inventory_locations' THEN '- ARRAY[''vehicleModel'',''licensePlate'',''inspectionExpiresAt'',''lastServiceAt'',''lastServiceKm'',''serviceVanTools'']' ELSE '' END,
  n.nspname,c.relname,
  CASE WHEN c.relname='_prisma_migrations' THEN 'WHERE migration_name <> ''20261229100000_service_van_details''' ELSE '' END)
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind IN ('r','p')
\gexec
SELECT format(
  'SELECT jsonb_build_array(''sequence'', %L, encode(sha256(convert_to(jsonb_build_array(last_value,is_called)::text,''UTF8'')),''hex'')) FROM %I.%I;',
  c.relname,n.nspname,c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind='S'
\gexec
ROLLBACK;
