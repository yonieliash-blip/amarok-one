import type { AuthSession } from "@amarok-one/types";
import { refreshSessionRequest } from "../api/auth";
import { isApiRequestError } from "../api/client";
import { clearSessionStorage, persistSession, readStoredAuthSession } from "./session-storage";

export type SessionScope = { userId: string; organizationId: string };
type Listener = (session: AuthSession) => void;

let tail: Promise<unknown> = Promise.resolve();
let latest: AuthSession | null = null;
const listeners = new Set<Listener>();

// Serialize rotations and local session mutations within the current JS runtime.
function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const result = tail.then(operation);
  tail = result.catch(() => undefined);
  return result;
}

function publish(session: AuthSession) {
  latest = session;
  for (const listener of listeners) listener(session);
}

export function subscribeToSessionRefresh(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function saveLoginSession(session: AuthSession): Promise<void> {
  return serialize(async () => {
    await persistSession(session);
    publish(session);
  });
}

export function refreshStoredSession(
  scope?: SessionScope,
  staleAccessToken?: string,
): Promise<AuthSession | null> {
  return serialize(async () => {
    const stored = await readStoredAuthSession();
    if (!stored) return null;
    if (
      scope &&
      (stored.userId !== scope.userId || stored.organizationId !== scope.organizationId)
    ) {
      return null;
    }
    if (
      staleAccessToken &&
      latest &&
      stored.refreshToken === latest.refreshToken &&
      latest.accessToken !== staleAccessToken &&
      stored.accessToken === latest.accessToken
    ) {
      return latest;
    }
    const session = await refreshSessionRequest(stored.refreshToken, stored.organizationId);
    if (
      (stored.userId && session.user.id !== stored.userId) ||
      (stored.organizationId && session.user.organization.id !== stored.organizationId)
    ) {
      throw new Error("Refreshed session identity changed");
    }
    // A headless runtime may have rotated concurrently. Never overwrite a newer
    // secure-store session that we can detect.
    const current = await readStoredAuthSession();
    if (!current || current.refreshToken !== stored.refreshToken) return null;
    await persistSession(session);
    publish(session);
    return session;
  });
}

export function isRejectedRefresh(error: unknown): boolean {
  return isApiRequestError(error) && (error.status === 401 || error.status === 403);
}

export function clearStoredMobileSession(scope?: SessionScope): Promise<AuthSession | null> {
  return serialize(async () => {
    const stored = await readStoredAuthSession();
    if (
      scope &&
      (!stored || stored.userId !== scope.userId || stored.organizationId !== scope.organizationId)
    ) {
      return null;
    }
    const previous = latest?.refreshToken === stored?.refreshToken ? latest : null;
    latest = null;
    await clearSessionStorage();
    return previous;
  });
}
