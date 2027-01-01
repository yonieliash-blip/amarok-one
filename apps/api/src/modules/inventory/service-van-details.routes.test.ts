import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../../lib/errors.js";
import type { AccessTokenPayload } from "../../lib/jwt.js";
import { inventoryRoutes } from "./inventory.routes.js";

const mocks = vi.hoisted(() => ({
  updateServiceVanDetails: vi.fn(),
  listInventoryOverview: vi.fn(),
}));

vi.mock("../../env.js", () => ({
  env: {
    JWT_SECRET: "synthetic-test-access-key-not-a-real-secret",
    JWT_REFRESH_SECRET: "synthetic-test-refresh-key-not-a-real-secret",
    JWT_EXPIRES_IN: "15m",
    JWT_REFRESH_EXPIRES_IN: "7d",
  },
}));

vi.mock("./inventory.service.js", () => ({
  updateServiceVanDetails: mocks.updateServiceVanDetails,
  listInventoryOverview: mocks.listInventoryOverview,
  createInventoryLocation: vi.fn(),
  addInventoryItem: vi.fn(),
  getMyVanInventory: vi.fn(),
}));

const organizationId = "11111111-1111-4111-8111-111111111111";
const otherOrganizationId = "22222222-2222-4222-8222-222222222222";
const locationId = "33333333-3333-4333-8333-333333333333";
const actorId = "44444444-4444-4444-8444-444444444444";
const roleId = "55555555-5555-4555-8555-555555555555";

const payload = {
  expectedUpdatedAt: "2026-12-29T10:00:00.000Z",
  vehicleModel: "Fiat Ducato",
  licensePlate: "12345678",
  inspectionExpiresAt: "2027-12-29",
  lastServiceAt: "2026-12-01",
  lastServiceKm: 120000,
  serviceVanTools: ["Wrench"],
};

function createApp(permissions: string[]) {
  const user: AccessTokenPayload = {
    sub: actorId,
    email: "synthetic@example.com",
    organizationId,
    organizationSlug: "synthetic",
    roleId,
    roleSlug: "service-manager",
    roles: [{ id: roleId, slug: "service-manager", name: "Service Manager" }],
    permissions,
    type: "access",
  };

  const app = new Hono();
  app.onError((error, context) => {
    if (error instanceof AppError) {
      return context.json({ code: error.code }, error.status);
    }
    throw error;
  });
  // Inject synthetic authenticated context; exercise the actual tenant and permission guards.
  app.use("*", async (context, next) => {
    context.set("auth", { user });
    await next();
  });
  app.route("/organizations/:organizationId/inventory", inventoryRoutes);
  return app;
}

function updateUrl(targetOrganizationId = organizationId): string {
  return `/organizations/${targetOrganizationId}/inventory/locations/${locationId}/service-van`;
}

function updateRequest(body: object = payload): RequestInit {
  return {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

describe("service van route authorization", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.updateServiceVanDetails.mockResolvedValue({ id: locationId });
    mocks.listInventoryOverview.mockResolvedValue({ vans: [] });
  });

  it("passes validated metadata and the authenticated actor to the tenant-scoped service", async () => {
    const app = createApp(["inventory:write"]);
    const response = await app.request(updateUrl(), updateRequest());

    expect(response.status).toBe(200);
    expect(mocks.updateServiceVanDetails).toHaveBeenCalledWith(
      organizationId,
      locationId,
      payload,
      actorId,
    );
  });

  it("denies metadata updates to read-only inventory users", async () => {
    const app = createApp(["inventory:read"]);
    const response = await app.request(updateUrl(), updateRequest());

    expect(response.status).toBe(403);
    expect(mocks.updateServiceVanDetails).not.toHaveBeenCalled();
  });

  it("denies cross-tenant updates even with inventory write permission", async () => {
    const app = createApp(["inventory:write"]);
    const response = await app.request(updateUrl(otherOrganizationId), updateRequest());

    expect(response.status).toBe(403);
    expect(mocks.updateServiceVanDetails).not.toHaveBeenCalled();
  });

  it("rejects attempted assignment or stock mutations through the metadata endpoint", async () => {
    const app = createApp(["inventory:write"]);
    const response = await app.request(
      updateUrl(),
      updateRequest({ ...payload, assignedUserId: actorId, items: [] }),
    );

    expect(response.status).toBe(400);
    expect(mocks.updateServiceVanDetails).not.toHaveBeenCalled();
  });

  it("does not expose the inventory overview across tenants", async () => {
    const app = createApp(["inventory:read"]);
    const response = await app.request(`/organizations/${otherOrganizationId}/inventory`);

    expect(response.status).toBe(403);
    expect(mocks.listInventoryOverview).not.toHaveBeenCalled();
  });
});
