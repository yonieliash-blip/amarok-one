-- Preserve existing inventory locations and stock. Extend service vans in place.
ALTER TABLE "inventory_locations"
  ADD COLUMN "vehicleModel" TEXT,
  ADD COLUMN "licensePlate" TEXT,
  ADD COLUMN "inspectionExpiresAt" DATE,
  ADD COLUMN "lastServiceAt" DATE,
  ADD COLUMN "lastServiceKm" INTEGER,
  ADD COLUMN "serviceVanTools" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD CONSTRAINT "inventory_locations_service_km_non_negative"
    CHECK ("lastServiceKm" IS NULL OR "lastServiceKm" >= 0);
