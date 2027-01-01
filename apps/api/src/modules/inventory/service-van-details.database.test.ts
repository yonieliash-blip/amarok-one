import { afterAll, describe, expect, it } from "vitest";

const databaseUrls = [
  "postgresql://fixture:fixture@127.0.0.1:5432/service_vans_fixture?schema=public",
  "postgresql://fixture:fixture@127.0.0.1:5432/service_vans_baseline_restore?schema=public",
];
const enabled = process.env.RUN_SERVICE_VANS_FIXTURE === "1";

describe.skipIf(!enabled)("service van details against disposable PostgreSQL", () => {
  let disconnect: (() => Promise<void>) | undefined;

  afterAll(async () => {
    await disconnect?.();
  });

  it("preserves stock and assignment, rejects stale and foreign-tenant edits, and audits", async () => {
    if (
      process.env.CI !== "true" ||
      process.env.NODE_ENV !== "test" ||
      !databaseUrls.includes(process.env.DATABASE_URL ?? "")
    ) {
      throw new Error("Disposable service vans fixture database required");
    }

    const { prisma } = await import("../../lib/prisma.js");
    const { runWithTenantContext, runWithoutTenantIsolation } =
      await import("../../lib/tenant-context.js");
    const { updateServiceVanDetails, listInventoryOverview } =
      await import("./inventory.service.js");
    disconnect = () => prisma.$disconnect();

    const setup = await runWithoutTenantIsolation(async () => {
      const org = await prisma.organization.create({
        data: { name: "Synthetic vans", slug: "synthetic-vans" },
      });
      const other = await prisma.organization.create({
        data: { name: "Other synthetic tenant", slug: "other-synthetic-vans" },
      });
      const technician = await prisma.user.create({
        data: { email: "van-fixture@example.test", displayName: "Fixture technician" },
      });
      const van = await prisma.inventoryLocation.create({
        data: {
          organizationId: org.id,
          name: "Fixture van",
          type: "SERVICE_VAN",
          assignedUserId: technician.id,
        },
      });
      const otherVan = await prisma.inventoryLocation.create({
        data: { organizationId: other.id, name: "Foreign van", type: "SERVICE_VAN" },
      });
      const category = await prisma.partCategory.create({
        data: { organizationId: org.id, name: "Fixture category" },
      });
      const subcategory = await prisma.partSubcategory.create({
        data: { organizationId: org.id, categoryId: category.id, name: "Fixture subcategory" },
      });
      const part = await prisma.catalogPart.create({
        data: {
          organizationId: org.id,
          categoryId: category.id,
          subcategoryId: subcategory.id,
          name: "Fixture filter",
        },
      });
      const item = await prisma.inventoryItem.create({
        data: { organizationId: org.id, locationId: van.id, partId: part.id, quantity: 7 },
      });
      return { org, other, technician, van, otherVan, item };
    });

    expect(setup.van.serviceVanTools).toEqual([]);
    expect(setup.van.vehicleModel).toBeNull();
    const input = {
      expectedUpdatedAt: setup.van.updatedAt.toISOString(),
      vehicleModel: "Fixture van model",
      licensePlate: "12345678",
      inspectionExpiresAt: "2027-12-29",
      lastServiceAt: "2026-12-01",
      lastServiceKm: 120000,
      serviceVanTools: ["Wrench", "Meter"],
    };

    await runWithTenantContext({ organizationId: setup.org.id }, async () => {
      const updated = await updateServiceVanDetails(
        setup.org.id,
        setup.van.id,
        input,
        setup.technician.id,
      );
      expect(updated).toMatchObject({
        id: setup.van.id,
        vehicleModel: input.vehicleModel,
        assignedUserId: setup.technician.id,
        lastServiceKm: input.lastServiceKm,
        serviceVanTools: input.serviceVanTools,
      });
      await expect(
        updateServiceVanDetails(setup.org.id, setup.van.id, input, setup.technician.id),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      await expect(
        updateServiceVanDetails(setup.org.id, setup.otherVan.id, input, setup.technician.id),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });

      const overview = await listInventoryOverview(setup.org.id);
      expect(overview.vans).toHaveLength(1);
      expect(overview.vans[0]).toMatchObject({
        id: setup.van.id,
        assignedUserId: setup.technician.id,
        items: [{ id: setup.item.id, quantity: 7 }],
      });
      const audit = await prisma.auditLog.findMany({
        where: { organizationId: setup.org.id, action: "inventory.service_van.updated" },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ entityId: setup.van.id, actorId: setup.technician.id });
    });

    await runWithTenantContext({ organizationId: setup.other.id }, async () => {
      const untouched = await prisma.inventoryLocation.findFirst({
        where: { organizationId: setup.other.id, id: setup.otherVan.id },
      });
      expect(untouched?.vehicleModel).toBeNull();
    });
  }, 30000);
});
