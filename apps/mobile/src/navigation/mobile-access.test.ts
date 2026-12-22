import { describe, expect, it } from "vitest";
import type { AuthUser } from "@amarok-one/types";
import { canUpdateOwnTask, getMobileHome, getMobileSections } from "./mobile-access";

function user(role: string, permissions: string[]): AuthUser {
  const primaryRole = { id: "role", slug: role, name: role };
  return {
    id: "fixture",
    email: "fixture@example.invalid",
    displayName: "Fixture",
    organization: { id: "org", slug: "fixture", name: "Fixture" },
    role: primaryRole,
    roles: [primaryRole],
    permissions: permissions.map((slug) => ({ id: slug, slug, name: slug })),
  };
}

describe("native mobile access", () => {
  it("routes manager to authorized operational lists", () => {
    const manager = user("organization-owner", [
      "dashboard:read",
      "service_calls:read",
      "customers:read",
      "equipment:read",
      "tasks:read",
      "document_cases:read",
    ]);
    expect(getMobileHome(manager)).toBe("manager");
    expect(getMobileSections(manager)).toEqual([
      "service-calls",
      "customers",
      "equipment",
      "tasks",
      "document-cases",
    ]);
  });

  it("routes office users only to their permitted office lists", () => {
    const office = user("accounting", [
      "dashboard:read",
      "accounting:read",
      "tasks:read",
      "document_cases:read",
    ]);
    expect(getMobileHome(office)).toBe("office");
    expect(getMobileSections(office)).toEqual(["tasks", "document-cases"]);
  });

  it("preserves assigned-only field workflow and personal tasks", () => {
    const technician = user("technician", [
      "my_service_calls:read",
      "my_service_calls:write",
      "tasks:read",
      "customers:read",
    ]);
    expect(getMobileHome(technician)).toBe("technician");
    expect(getMobileSections(technician)).toEqual(["tasks"]);
  });

  it("fails closed for unknown roles, missing permissions and mixed field authority", () => {
    expect(getMobileHome(null)).toBe("restricted");
    expect(getMobileHome(user("accounting", ["tasks:read"]))).toBe("restricted");
    expect(getMobileHome(user("organization-owner", ["dashboard:read"]))).toBe("restricted");
    expect(getMobileHome(user("unknown", ["dashboard:read"]))).toBe("restricted");
    const mixed = user("technician", [
      "my_service_calls:read",
      "my_service_calls:write",
      "service_calls:read",
      "tasks:read",
    ]);
    expect(getMobileHome(mixed)).toBe("restricted");
    expect(getMobileSections(mixed)).toEqual([]);
  });
});

describe("native task permissions", () => {
  it("only allows changing a permitted user's own incomplete tasks", () => {
    const tech = user("technician", [
      "my_service_calls:read",
      "my_service_calls:write",
      "tasks:read",
      "tasks:write",
    ]);
    expect(canUpdateOwnTask(tech, { assignedToId: tech.id, status: "open" })).toBe(true);
    expect(canUpdateOwnTask(tech, { assignedToId: "another", status: "open" })).toBe(false);
    expect(canUpdateOwnTask(tech, { assignedToId: tech.id, status: "completed" })).toBe(false);
    expect(
      canUpdateOwnTask(
        user("technician", ["my_service_calls:read", "my_service_calls:write", "tasks:read"]),
        { assignedToId: tech.id, status: "open" },
      ),
    ).toBe(false);
    expect(canUpdateOwnTask(null, { assignedToId: tech.id, status: "open" })).toBe(false);
  });
});
