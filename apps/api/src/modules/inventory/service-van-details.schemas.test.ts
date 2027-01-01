import { describe, expect, it } from "vitest";
import { updateServiceVanDetailsSchema } from "./inventory.schemas.js";

const valid = {
  expectedUpdatedAt: "2026-12-29T10:00:00.000Z",
  vehicleModel: "Fiat Ducato",
  licensePlate: "12345678",
  inspectionExpiresAt: "2027-12-29",
  lastServiceAt: "2026-12-01",
  lastServiceKm: 120000,
  serviceVanTools: ["Wrench"],
};

describe("service van details", () => {
  it("accepts valid vehicle details and unknown optional values", () => {
    expect(updateServiceVanDetailsSchema.safeParse(valid).success).toBe(true);
    expect(
      updateServiceVanDetailsSchema.safeParse({
        ...valid,
        lastServiceKm: null,
        vehicleModel: null,
      }).success,
    ).toBe(true);
  });

  it("rejects invalid mileage, dates, and assignment or stock changes", () => {
    expect(updateServiceVanDetailsSchema.safeParse({ ...valid, lastServiceKm: -1 }).success).toBe(
      false,
    );
    expect(
      updateServiceVanDetailsSchema.safeParse({ ...valid, inspectionExpiresAt: "2027-02-30" })
        .success,
    ).toBe(false);
    expect(
      updateServiceVanDetailsSchema.safeParse({ ...valid, assignedUserId: "other-user" }).success,
    ).toBe(false);
  });
});
