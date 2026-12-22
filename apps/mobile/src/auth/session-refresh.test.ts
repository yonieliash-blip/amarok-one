import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthSession } from "@amarok-one/types";
import type { StoredAuthSession } from "./session-storage";

const storage = vi.hoisted(() => ({
  value: null as StoredAuthSession | null,
  refresh: vi.fn(),
}));

vi.mock("../api/auth", () => ({ refreshSessionRequest: storage.refresh }));
vi.mock("./session-storage", () => ({
  readStoredAuthSession: async () => storage.value,
  persistSession: async (session: AuthSession) => {
    storage.value = {
      refreshToken: session.refreshToken,
      organizationId: session.user.organization.id,
      userId: session.user.id,
      accessToken: session.accessToken,
    };
  },
  clearSessionStorage: async () => {
    storage.value = null;
  },
}));

import {
  clearStoredMobileSession,
  refreshStoredSession,
  saveLoginSession,
  subscribeToSessionRefresh,
} from "./session-refresh";

const scope = { userId: "user-a", organizationId: "org-a" };
function session(
  n: number,
  userId = scope.userId,
  organizationId = scope.organizationId,
): AuthSession {
  const role = { id: "role", slug: "technician", name: "Technician" };
  return {
    accessToken: "access-" + n,
    refreshToken: "refresh-" + n,
    expiresIn: 900,
    tokenType: "Bearer",
    user: {
      id: userId,
      organization: { id: organizationId, slug: "fixture", name: "Fixture" },
      displayName: "Fixture",
      email: "fixture@example.invalid",
      role,
      roles: [role],
      permissions: [],
    },
  };
}

beforeEach(async () => {
  await clearStoredMobileSession();
  storage.refresh.mockReset();
});

describe("mobile refresh coordination", () => {
  it("rotates only once for simultaneous stale-token callers and publishes the result", async () => {
    await saveLoginSession(session(1));
    const notify = vi.fn();
    const unsubscribe = subscribeToSessionRefresh(notify);
    storage.refresh.mockResolvedValue(session(2));
    try {
      const results = await Promise.all([
        refreshStoredSession(scope, "access-1"),
        refreshStoredSession(scope, "access-1"),
        refreshStoredSession(scope, "access-1"),
      ]);
      expect(results).toEqual([session(2), session(2), session(2)]);
      expect(storage.refresh).toHaveBeenCalledExactlyOnceWith("refresh-1", "org-a");
      expect(notify).toHaveBeenCalledTimes(1);
    } finally {
      unsubscribe();
    }
  });

  it("rejects a different account or organization without contacting the API", async () => {
    await saveLoginSession(session(1));
    expect(await refreshStoredSession({ ...scope, userId: "other" })).toBeNull();
    expect(await refreshStoredSession({ ...scope, organizationId: "other" })).toBeNull();
    expect(storage.refresh).not.toHaveBeenCalled();
  });

  it("does not persist a response with the wrong tenant", async () => {
    await saveLoginSession(session(1));
    storage.refresh.mockResolvedValue(session(2, "user-a", "org-b"));
    await expect(refreshStoredSession(scope, "access-1")).rejects.toThrow("identity changed");
    expect(storage.value?.refreshToken).toBe("refresh-1");
  });

  it("retains the session after a transient refresh failure", async () => {
    await saveLoginSession(session(1));
    storage.refresh.mockRejectedValue(new Error("offline"));
    await expect(refreshStoredSession(scope, "access-1")).rejects.toThrow("offline");
    expect(storage.value?.refreshToken).toBe("refresh-1");
    storage.refresh.mockResolvedValue(session(2));
    expect(await refreshStoredSession(scope, "access-1")).toEqual(session(2));
  });

  it("serializes logout with rotation and prevents a later refresh from restoring logout", async () => {
    await saveLoginSession(session(1));
    storage.refresh.mockResolvedValue(session(2));
    const refresh = refreshStoredSession(scope, "access-1");
    const logout = clearStoredMobileSession(scope);
    await refresh;
    expect(await logout).toEqual(session(2));
    expect(storage.value).toBeNull();
    expect(await refreshStoredSession(scope, "access-2")).toBeNull();
    expect(storage.refresh).toHaveBeenCalledTimes(1);
  });

  it("does not overwrite a concurrently replaced secure-store session", async () => {
    await saveLoginSession(session(1));
    storage.refresh.mockImplementation(async () => {
      storage.value = { refreshToken: "newer", userId: "user-a", organizationId: "org-a" };
      return session(2);
    });
    expect(await refreshStoredSession(scope, "access-1")).toBeNull();
    expect(storage.value?.refreshToken).toBe("newer");
  });

  it("upgrades a legacy token without inventing an organization identifier", async () => {
    storage.value = { refreshToken: "legacy" };
    storage.refresh.mockResolvedValue(session(2));
    expect(await refreshStoredSession()).toEqual(session(2));
    expect(storage.refresh).toHaveBeenCalledExactlyOnceWith("legacy", undefined);
    expect(storage.value?.organizationId).toBe("org-a");
  });
});
