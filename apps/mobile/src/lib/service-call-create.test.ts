import { describe, expect, it } from "vitest";
import type { Customer, CustomerSite, Equipment } from "@amarok-one/types";
import { buildMobileCall } from "./service-call-create";

const customer = { id: "customer-a" } as Customer;
const site = { id: "site-a", customerId: customer.id } as CustomerSite;
const equipment = {
  id: "equipment-a",
  customerId: customer.id,
  customerSiteId: site.id,
} as Equipment;
const base = {
  customer,
  site,
  equipment,
  title: "  Repair  ",
  description: "  Details  ",
  model: "",
};

describe("mobile service call request", () => {
  it("uses selected customer, site and equipment without lifecycle fields", () => {
    expect(buildMobileCall(base)).toEqual({
      title: "Repair",
      description: "Details",
      customerId: customer.id,
      customerSiteId: site.id,
      equipmentId: equipment.id,
    });
  });

  it("allows one-off equipment without creating a catalog record", () => {
    expect(
      buildMobileCall({ ...base, equipment: null, site: null, model: "  CAT 775G  " }),
    ).toEqual({
      title: "Repair",
      description: "Details",
      customerId: customer.id,
      equipmentModel: "CAT 775G",
    });
  });

  it("rejects mismatched customer, site or equipment", () => {
    expect(() => buildMobileCall({ ...base, site: null })).toThrow();
    expect(() => buildMobileCall({ ...base, site: { ...site, customerId: "other" } })).toThrow();
    expect(() =>
      buildMobileCall({ ...base, equipment: { ...equipment, customerId: "other" } }),
    ).toThrow();
  });

  it("requires customer, title and equipment or model", () => {
    expect(() => buildMobileCall({ ...base, customer: null })).toThrow();
    expect(() => buildMobileCall({ ...base, title: " " })).toThrow();
    expect(() => buildMobileCall({ ...base, equipment: null })).toThrow();
  });
});
