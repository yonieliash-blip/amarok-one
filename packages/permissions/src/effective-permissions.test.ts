import { describe, expect, it } from "vitest";
import { PERMISSIONS, TENANT_PERMISSION_SLUGS } from "./permissions.js";
import {
  ORGANIZATION_OWNER_ROLE_SLUG,
  resolveEffectivePermissions,
} from "./effective-permissions.js";
import { expandModulePermissions } from "./modules.js";
import { isAssignedServiceCallsOnly } from "./engine.js";
import { canAccessPath } from "./routes.js";

describe("resolveEffectivePermissions", () => {
  it("grants all tenant permissions to organization owner regardless of modules", () => {
    const result = resolveEffectivePermissions({
      isOrganizationOwner: true,
      primaryRoleSlug: ORGANIZATION_OWNER_ROLE_SLUG,
      primaryRoleIsOwner: true,
      enabledModules: ["core"],
    });

    expect(result.isOrganizationOwner).toBe(true);
    expect(result.permissions).toEqual(TENANT_PERMISSION_SLUGS);
    expect(result.enabledModules).toHaveLength(6);
  });

  it("grants service + inventory combination without role proliferation", () => {
    const result = resolveEffectivePermissions({
      isOrganizationOwner: false,
      primaryRoleSlug: "service-manager",
      primaryRoleIsOwner: false,
      enabledModules: ["core", "service", "inventory"],
    });

    expect(result.permissions).toContain(PERMISSIONS.SERVICE_CALLS_READ);
    expect(result.permissions).toContain(PERMISSIONS.INVENTORY_READ);
    expect(result.permissions).not.toContain(PERMISSIONS.ACCOUNTING_READ);
  });

  it("grants finance + inventory combination", () => {
    const result = resolveEffectivePermissions({
      isOrganizationOwner: false,
      primaryRoleSlug: "accounting",
      primaryRoleIsOwner: false,
      enabledModules: ["core", "finance", "inventory"],
    });

    expect(result.permissions).toContain(PERMISSIONS.ACCOUNTING_READ);
    expect(result.permissions).toContain(PERMISSIONS.INVENTORY_READ);
    expect(result.permissions).not.toContain(PERMISSIONS.SERVICE_CALLS_READ);
  });

  it("does not grant owner protection to system-administrator without owner flag", () => {
    const result = resolveEffectivePermissions({
      isOrganizationOwner: false,
      primaryRoleSlug: "system-administrator",
      primaryRoleIsOwner: false,
      enabledModules: ["core"],
    });

    expect(result.isOrganizationOwner).toBe(false);
    expect(result.permissions).toEqual(expandModulePermissions("core"));
  });

  it("technician with core module gets field permissions only", () => {
    const result = resolveEffectivePermissions({
      isOrganizationOwner: false,
      primaryRoleSlug: "technician",
      primaryRoleIsOwner: false,
      enabledModules: ["core"],
    });

    expect(result.permissions).toContain(PERMISSIONS.MY_SERVICE_CALLS_READ);
    expect(result.permissions).not.toContain(PERMISSIONS.SERVICE_CALLS_READ);
  });

  it("keeps the technician assigned-only even when a control-center module is enabled", () => {
    const result = resolveEffectivePermissions({
      isOrganizationOwner: false,
      primaryRoleSlug: "technician",
      primaryRoleIsOwner: false,
      enabledModules: ["core", "service"],
    });

    expect(result.enabledModules).toEqual(["core"]);
    expect(isAssignedServiceCallsOnly(result.permissions)).toBe(true);
    for (const permission of [
      PERMISSIONS.MY_SERVICE_CALLS_READ,
      PERMISSIONS.MY_SERVICE_CALLS_WRITE,
      PERMISSIONS.MY_ATTENDANCE_WRITE,
      PERMISSIONS.TASKS_READ,
      PERMISSIONS.TASKS_WRITE,
      PERMISSIONS.MESSAGES_READ,
      PERMISSIONS.MESSAGES_WRITE,
    ]) {
      expect(result.permissions).toContain(permission);
    }
    for (const permission of [
      PERMISSIONS.SERVICE_CALLS_READ,
      PERMISSIONS.SERVICE_CALLS_WRITE,
      PERMISSIONS.SERVICE_CALLS_ASSIGN,
      PERMISSIONS.SERVICE_CALLS_CLOSE,
      PERMISSIONS.TASKS_MANAGE,
      PERMISSIONS.MESSAGES_MANAGE,
      PERMISSIONS.USERS_WRITE,
    ]) {
      expect(result.permissions).not.toContain(permission);
    }
    const options = { activeRoleSlug: "technician" };
    expect(canAccessPath("/my/service-calls", result.permissions, options)).toBe(true);
    expect(canAccessPath("/tasks", result.permissions, options)).toBe(true);
    expect(canAccessPath("/service-calls/new", result.permissions, options)).toBe(false);
    expect(canAccessPath("/technicians", result.permissions, options)).toBe(false);
    expect(canAccessPath("/dashboard/accounting", result.permissions, options)).toBe(false);
  });

  it("does not escalate a technician through other management modules or restore disabled core", () => {
    const result = resolveEffectivePermissions({
      isOrganizationOwner: false,
      primaryRoleSlug: "technician",
      primaryRoleIsOwner: false,
      enabledModules: ["core", "service", "finance", "office", "inventory", "administration"],
    });
    expect(result.enabledModules).toEqual(["core"]);
    expect(result.permissions).not.toContain(PERMISSIONS.ACCOUNTING_READ);
    expect(result.permissions).not.toContain(PERMISSIONS.INVENTORY_READ);
    expect(result.permissions).not.toContain(PERMISSIONS.DOCUMENT_CASES_READ);
    const disabled = resolveEffectivePermissions({
      isOrganizationOwner: false,
      primaryRoleSlug: "technician",
      primaryRoleIsOwner: false,
      enabledModules: ["service"],
    });
    expect(disabled.permissions).toEqual([]);
    expect(disabled.enabledModules).toEqual([]);
  });

  it("gives office workers their own task access and service managers task management", () => {
    const officeWorker = resolveEffectivePermissions({
      isOrganizationOwner: false,
      primaryRoleSlug: "service-coordinator",
      primaryRoleIsOwner: false,
      enabledModules: ["core", "service", "office"],
    });
    const manager = resolveEffectivePermissions({
      isOrganizationOwner: false,
      primaryRoleSlug: "service-manager",
      primaryRoleIsOwner: false,
      enabledModules: ["core", "service", "office", "administration"],
    });

    expect(officeWorker.permissions).toContain(PERMISSIONS.TASKS_READ);
    expect(officeWorker.permissions).toContain(PERMISSIONS.TASKS_WRITE);
    expect(officeWorker.permissions).not.toContain(PERMISSIONS.TASKS_MANAGE);
    expect(manager.permissions).toContain(PERMISSIONS.TASKS_MANAGE);
  });
});
