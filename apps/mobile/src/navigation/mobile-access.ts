import type { AuthUser, Task } from "@amarok-one/types";
import { isAssignedServiceCallsOnly } from "@amarok-one/permissions";

export type MobileHome = "manager" | "office" | "technician" | "restricted";
export type MobileSection =
  "customers" | "equipment" | "service-calls" | "tasks" | "document-cases";

const sections: Record<MobileSection, string> = {
  customers: "customers:read",
  equipment: "equipment:read",
  "service-calls": "service_calls:read",
  tasks: "tasks:read",
  "document-cases": "document_cases:read",
};

export function getMobileHome(user: AuthUser | null): MobileHome {
  if (!user) return "restricted";
  const permissions = user.permissions.map((permission) => permission.slug);
  switch (user.role.slug) {
    case "technician":
      return isAssignedServiceCallsOnly(permissions) &&
        permissions.includes("my_service_calls:write")
        ? "technician"
        : "restricted";
    case "organization-owner":
    case "system-administrator":
    case "service-manager":
    case "service-coordinator":
      return permissions.includes("dashboard:read") && permissions.includes("service_calls:read")
        ? "manager"
        : "restricted";
    case "accounting":
      return permissions.includes("dashboard:read") && permissions.includes("accounting:read")
        ? "office"
        : "restricted";
    default:
      return "restricted";
  }
}

export function getMobileSections(user: AuthUser | null): MobileSection[] {
  if (!user) return [];
  const home = getMobileHome(user);
  const granted = new Set(user.permissions.map((permission) => permission.slug));
  const candidates: MobileSection[] =
    home === "manager"
      ? ["service-calls", "customers", "equipment", "tasks", "document-cases"]
      : home === "office"
        ? ["tasks", "document-cases", "customers"]
        : home === "technician"
          ? ["tasks"]
          : [];
  return candidates.filter((section) => granted.has(sections[section]));
}

export function canUpdateOwnTask(
  user: AuthUser | null,
  task: Pick<Task, "assignedToId" | "status">,
): boolean {
  return (
    !!user &&
    getMobileSections(user).includes("tasks") &&
    task.assignedToId === user.id &&
    task.status !== "completed" &&
    user.permissions.some((p) => p.slug === "tasks:write" || p.slug === "tasks:manage")
  );
}

export function canCreateMobileServiceCall(user: AuthUser | null): boolean {
  const granted = new Set(user?.permissions.map((p) => p.slug) ?? []);
  return (
    getMobileHome(user) === "manager" &&
    [
      "service_calls:read",
      "service_calls:write",
      "customers:read",
      "equipment:read",
      "my_attendance:read",
      "my_attendance:write",
    ].every((p) => granted.has(p))
  );
}
