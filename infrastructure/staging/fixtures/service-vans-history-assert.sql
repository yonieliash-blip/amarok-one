-- Semantic assertions on the synthetic PostgreSQL instance only.
BEGIN;
DO $$
BEGIN
  IF current_database() NOT IN ('service_vans_baseline_restore', 'service_vans_fixture') OR current_user <> 'fixture' THEN
    RAISE EXCEPTION 'Not the authorized disposable database';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT (i.indisvalid AND i.indisready AND i.indislive))
     OR EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='public' AND NOT c.convalidated)
     OR NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid=to_regclass('public."customers_organizationId_customerNumber_active_key"') AND i.indisunique AND pg_get_indexdef(i.indexrelid)='CREATE UNIQUE INDEX "customers_organizationId_customerNumber_active_key" ON public.customers USING btree ("organizationId", "customerNumber") WHERE ("deletedAt" IS NULL)')
     OR NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid=to_regclass('public."service_calls_organizationId_lifecycleState_idx"') AND pg_get_indexdef(i.indexrelid)='CREATE INDEX "service_calls_organizationId_lifecycleState_idx" ON public.service_calls USING btree ("organizationId", "lifecycleState")')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conname='document_case_task_links_documentVersionId_fkey' AND c.conrelid='public.document_case_task_links'::regclass AND c.confrelid='public.document_case_document_versions'::regclass AND c.confdeltype='n' AND c.confupdtype='c')
     OR NOT EXISTS (SELECT 1 FROM inventory_locations WHERE id='10000000-0000-4000-8000-000000000003' AND "assignedUserId"='10000000-0000-4000-8000-000000000002' AND "vehicleModel" IS NULL AND "licensePlate" IS NULL AND "inspectionExpiresAt" IS NULL AND "lastServiceAt" IS NULL AND "lastServiceKm" IS NULL AND cardinality("serviceVanTools")=0)
     OR NOT EXISTS (SELECT 1 FROM inventory_items WHERE id='10000000-0000-4000-8000-000000000007' AND quantity=13)
     THEN RAISE EXCEPTION 'Historical physical or inventory contract changed';
  END IF;
  BEGIN
    UPDATE inventory_locations SET "lastServiceKm"=-1 WHERE id='10000000-0000-4000-8000-000000000003';
    RAISE EXCEPTION 'Negative mileage accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO organizations (id,name,slug,"updatedAt") VALUES ('30000000-0000-4000-8000-000000000007','Historical second fixture tenant','historical-fixture-other',now());
  INSERT INTO customers (id,"organizationId",name,"customerNumber","updatedAt") VALUES ('30000000-0000-4000-8000-000000000008','30000000-0000-4000-8000-000000000007','Other fixture customer','HISTORICAL-FIXTURE-1',now());
  BEGIN
    INSERT INTO customers (id,"organizationId",name,"customerNumber","updatedAt") VALUES ('30000000-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000000001','Duplicate active fixture customer','HISTORICAL-FIXTURE-1',now());
    RAISE EXCEPTION 'Duplicate customer number accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  UPDATE customers SET "deletedAt"=now() WHERE id='10000000-0000-4000-8000-000000000008';
  INSERT INTO customers (id,"organizationId",name,"customerNumber","updatedAt") VALUES ('30000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000001','Replacement fixture customer','HISTORICAL-FIXTURE-1',now());
  IF (SELECT count(*) FROM customers WHERE "organizationId"='10000000-0000-4000-8000-000000000001' AND "customerNumber"='HISTORICAL-FIXTURE-1')<>2 THEN RAISE EXCEPTION 'Soft-deleted history lost'; END IF;
END $$;
ROLLBACK;
