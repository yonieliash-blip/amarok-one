-- Disposable CI fixture only. This is a simulation of seven audited metadata
-- records, NOT a reconciliation operation, NOT a replay of legacy SQL, and
-- never a procedure for an existing database.
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'service_vans_baseline_restore'
     OR current_user <> 'fixture'
     OR inet_server_port() IS DISTINCT FROM NULL
     OR EXISTS (SELECT 1 FROM organizations)
     OR EXISTS (SELECT 1 FROM users)
     OR EXISTS (SELECT 1 FROM customers)
     OR EXISTS (SELECT 1 FROM inventory_locations)
     OR EXISTS (SELECT 1 FROM inventory_items)
     OR (SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) <> 32
     OR EXISTS (SELECT 1 FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL)
     OR (SELECT count(*) FROM _prisma_migrations WHERE migration_name = '20261002040000_amarok_operational_numbers' AND checksum = 'cf108a74b2abb7484516913b475204552d4624da1544e4180973b9b450cdff36' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) <> 1
     OR EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name IN ('20260919110000_equipment_catalog','20260919130000_work_reports','20260919173000_work_report_number_sequence','20260920123000_customer_sites','20260921215000_service_call_number_sequence','20260922001500_inventory_locations','20261229100000_service_van_details')) THEN
    RAISE EXCEPTION 'Not the exact disposable baseline fixture';
  END IF;
END $$;
UPDATE _prisma_migrations
SET checksum = 'dac581d5d75fdffffe9da026717415668fcca909932c3a7825fa0ccc04f9d96d'
WHERE migration_name = '20261002040000_amarok_operational_numbers'
  AND finished_at IS NOT NULL AND rolled_back_at IS NULL;
INSERT INTO _prisma_migrations (id, checksum, finished_at, migration_name, started_at, applied_steps_count)
VALUES
('30000000-0000-4000-8000-000000000001','a2d55206fc53157ce2e55051bc0e6ea64849c369d91444bdc7f3c773015adfc0',now(),'20260919110000_equipment_catalog',now(),1),
('30000000-0000-4000-8000-000000000002','43583ecc52bfb6b39163ac0d8c52b8ec70c45b3ceae103fdc737b069cf9c0e1e',now(),'20260919130000_work_reports',now(),1),
('30000000-0000-4000-8000-000000000003','4313b5c7e3adcd1303497d0d9163e18152e31ca9ac1121987e1abc2a1512a861',now(),'20260919173000_work_report_number_sequence',now(),1),
('30000000-0000-4000-8000-000000000004','d33a3fe7891998e39bc05cfb31921022dceb68df424a8a4b29c0479002f01701',now(),'20260920123000_customer_sites',now(),1),
('30000000-0000-4000-8000-000000000005','7c043f180ad42e41cef22040620e61d037b040a872cb9b89f2d3a89ad0736957',now(),'20260921215000_service_call_number_sequence',now(),1),
('30000000-0000-4000-8000-000000000006','effbdb2adcf0f13cb4b85d48ee6bb99546397242cfcaaaa999871aa97d08e51b',now(),'20260922001500_inventory_locations',now(),1);

INSERT INTO organizations (id, name, slug, "updatedAt") VALUES
('10000000-0000-4000-8000-000000000001','Historical fixture tenant','historical-van-fixture',now());
INSERT INTO users (id, email, "displayName", "updatedAt") VALUES
('10000000-0000-4000-8000-000000000002','existing-van@example.test','Existing fixture technician',now());
INSERT INTO inventory_locations (id, "organizationId", name, type, "assignedUserId", "updatedAt") VALUES
('10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','Existing fixture van','SERVICE_VAN','10000000-0000-4000-8000-000000000002',now());
INSERT INTO part_categories (id, "organizationId", name, "updatedAt") VALUES
('10000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','Fixture category',now());
INSERT INTO part_subcategories (id, "organizationId", "categoryId", name, "updatedAt") VALUES
('10000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000004','Fixture subcategory',now());
INSERT INTO catalog_parts (id, "organizationId", "categoryId", "subcategoryId", name, "updatedAt") VALUES
('10000000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000005','Fixture part',now());
INSERT INTO inventory_items (id, "organizationId", "locationId", "partId", quantity, "updatedAt") VALUES
('10000000-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000006',13,now());
INSERT INTO customers (id, "organizationId", name, "customerNumber", "updatedAt") VALUES
('10000000-0000-4000-8000-000000000008','10000000-0000-4000-8000-000000000001','Historical fixture customer','HISTORICAL-FIXTURE-1',now());
COMMIT;
