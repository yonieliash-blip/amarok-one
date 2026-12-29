import { beforeEach, describe, expect, it, vi } from "vitest";
import { updateServiceVanDetails } from "./inventory.service.js";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  updateMany: vi.fn(),
  auditCreate: vi.fn(),
  assertOrganizationExists: vi.fn(),
}));

const tx = {
  inventoryLocation: { findFirst: mocks.findFirst, updateMany: mocks.updateMany },
  auditLog: { create: mocks.auditCreate },
};

vi.mock("../../lib/prisma.js", () => ({
  prisma: {
    $transaction: (work: (client: typeof tx) => unknown) => work(tx),
  },
}));

vi.mock("../organizations/organization.service.js", () => ({
  assertOrganizationExists: mocks.assertOrganizationExists,
}));

const organizationId = "11111111-1111-4111-8111-111111111111";
const locationId = "22222222-2222-4222-8222-222222222222";
const technicianId = "33333333-3333-4333-8333-333333333333";
const actorId = "44444444-4444-4444-8444-444444444444";
const input = {
  expectedUpdatedAt: "2026-12-29T10:00:00.000Z",
  vehicleModel: "Fiat Ducato",
  licensePlate: "12345678",
  inspectionExpiresAt: "2027-12-29",
  lastServiceAt: "2026-12-01",
  lastServiceKm: 120000,
  serviceVanTools: ["Wrench"],
};
const scope = {
  id: locationId,
  organizationId,
  type: "SERVICE_VAN",
  deletedAt: null,
};

describe("service van metadata updates", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.assertOrganizationExists.mockResolvedValue(undefined);
  });

  it("does not update or audit a van outside the active tenant and location scope", async () => {
    mocks.findFirst.mockResolvedValue(null);

    const result = updateServiceVanDetails(organizationId, locationId, input, actorId);
    await expect(result).rejects.toMatchObject({ code: "NOT_FOUND" });

    expect(mocks.findFirst).toHaveBeenCalledWith({ where: scope });
    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it("rejects a stale edit without writing an audit record", async () => {
    mocks.findFirst.mockResolvedValue({ id: locationId });
    mocks.updateMany.mockResolvedValue({ count: 0 });

    const result = updateServiceVanDetails(organizationId, locationId, input, actorId);
    await expect(result).rejects.toMatchObject({ code: "CONFLICT" });

    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ...scope, updatedAt: new Date(input.expectedUpdatedAt) },
      }),
    );
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it("updates only scoped metadata, preserves assignment and audits the actor", async () => {
    const row = {
      id: locationId,
      organizationId,
      name: "Synthetic van",
      type: "SERVICE_VAN",
      assignedUserId: technicianId,
      assignedUser: { displayName: "Synthetic technician" },
      createdAt: new Date(input.expectedUpdatedAt),
      updatedAt: new Date("2026-12-29T10:01:00.000Z"),
      vehicleModel: input.vehicleModel,
      licensePlate: input.licensePlate,
      inspectionExpiresAt: new Date(input.inspectionExpiresAt),
      lastServiceAt: new Date(input.lastServiceAt),
      lastServiceKm: input.lastServiceKm,
      serviceVanTools: input.serviceVanTools,
    };
    mocks.findFirst.mockResolvedValueOnce({ id: locationId }).mockResolvedValueOnce(row);
    mocks.updateMany.mockResolvedValue({ count: 1 });

    const result = updateServiceVanDetails(organizationId, locationId, input, actorId);
    await expect(result).resolves.toMatchObject({
      id: locationId,
      assignedUserId: technicianId,
      vehicleModel: input.vehicleModel,
      lastServiceKm: input.lastServiceKm,
    });

    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { ...scope, updatedAt: new Date(input.expectedUpdatedAt) },
      data: {
        vehicleModel: input.vehicleModel,
        licensePlate: input.licensePlate,
        inspectionExpiresAt: new Date(input.inspectionExpiresAt),
        lastServiceAt: new Date(input.lastServiceAt),
        lastServiceKm: input.lastServiceKm,
        serviceVanTools: input.serviceVanTools,
      },
    });
    expect(mocks.findFirst).toHaveBeenLastCalledWith({
      where: scope,
      include: { assignedUser: { select: { displayName: true } } },
    });
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: {
        organizationId,
        actorId,
        action: "inventory.service_van.updated",
        entityType: "InventoryLocation",
        entityId: locationId,
        metadata: {
          vehicleModel: input.vehicleModel,
          licensePlate: input.licensePlate,
          inspectionExpiresAt: input.inspectionExpiresAt,
          lastServiceAt: input.lastServiceAt,
          lastServiceKm: input.lastServiceKm,
          serviceVanTools: input.serviceVanTools,
        },
      },
    });
  });
});
