import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState } from "react-native";
import type { AuthSession, AuthUser } from "@amarok-one/types";
import { getMobileHome } from "../navigation/mobile-access";
import { loginRequest, logoutRequest } from "../api/auth";
import { registerSessionRefreshHandler } from "../api/client";
import { stopBackgroundShiftTracking } from "../location/background-shift-location";
import {
  clearStoredMobileSession,
  isRejectedRefresh,
  refreshStoredSession,
  saveLoginSession,
  subscribeToSessionRefresh,
} from "./session-refresh";

type AuthStatus = "loading" | "authenticated" | "unauthenticated";

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  accessToken: string | null;
  login: (email: string, password: string, organizationSlug?: string) => Promise<void>;
  logout: () => Promise<void>;
  isTechnician: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const REFRESH_BUFFER_MS = 60_000;
const RETRY_MS = 30_000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [session, setSession] = useState<AuthSession | null>(null);
  const current = useRef<AuthSession | null>(null);
  const accepting = useRef(true);
  const expiresAt = useRef(0);
  const nextAttempt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refreshInFlight = useRef<Promise<void> | null>(null);

  const stopTimer = useCallback(() => {
    if (timer.current !== undefined) clearTimeout(timer.current);
    timer.current = undefined;
  }, []);

  const forget = useCallback(async () => {
    accepting.current = false;
    stopTimer();
    const previous = current.current;
    current.current = null;
    setSession(null);
    setStatus("unauthenticated");
    const scope = previous
      ? { userId: previous.user.id, organizationId: previous.user.organization.id }
      : undefined;
    const clearing = clearStoredMobileSession(scope).catch(() => null);
    await stopBackgroundShiftTracking().catch(() => undefined);
    const cleared = await clearing;
    const revoke = cleared ?? previous;
    if (revoke) await logoutRequest(revoke.accessToken, revoke.refreshToken).catch(() => undefined);
  }, [stopTimer]);

  const refresh = useCallback(
    function runRefresh(force = false): Promise<void> {
      if (!accepting.current) return Promise.resolve();
      if (refreshInFlight.current) return refreshInFlight.current;
      const previous = current.current;
      if (!force && previous && Date.now() < expiresAt.current - REFRESH_BUFFER_MS)
        return Promise.resolve();
      if (Date.now() < nextAttempt.current) return Promise.resolve();
      const scope = previous
        ? { userId: previous.user.id, organizationId: previous.user.organization.id }
        : undefined;
      const work = (async () => {
        try {
          const fresh = await refreshStoredSession(scope, previous?.accessToken);
          if (!accepting.current) return;
          if (!fresh) {
            if (!previous) setStatus("unauthenticated");
            else {
              nextAttempt.current = Date.now() + RETRY_MS;
              stopTimer();
              timer.current = setTimeout(() => {
                void runRefresh(true);
              }, RETRY_MS);
            }
            return;
          }
          if (getMobileHome(fresh.user) === "restricted") await forget();
        } catch (error) {
          if (!accepting.current) return;
          if (isRejectedRefresh(error)) {
            // Do not destroy a possibly newer refresh token from a headless task.
            accepting.current = false;
            stopTimer();
            current.current = null;
            setSession(null);
            setStatus("unauthenticated");
            await stopBackgroundShiftTracking().catch(() => undefined);
          } else {
            nextAttempt.current = Date.now() + RETRY_MS;
            if (!previous) setStatus("unauthenticated");
            else {
              stopTimer();
              timer.current = setTimeout(() => {
                void runRefresh(true);
              }, RETRY_MS);
            }
          }
        }
      })();
      refreshInFlight.current = work;
      void work.finally(() => {
        if (refreshInFlight.current === work) refreshInFlight.current = null;
      });
      return work;
    },
    [forget, stopTimer],
  );

  useEffect(() => {
    accepting.current = true;
    const unsubscribe = subscribeToSessionRefresh((fresh) => {
      if (!accepting.current) return;
      const previous = current.current;
      if (
        previous &&
        (fresh.user.id !== previous.user.id ||
          fresh.user.organization.id !== previous.user.organization.id)
      )
        return;
      if (getMobileHome(fresh.user) === "restricted") {
        void forget();
        return;
      }
      current.current = fresh;
      expiresAt.current = Date.now() + fresh.expiresIn * 1000;
      nextAttempt.current = Date.now() + 10_000;
      setSession(fresh);
      setStatus("authenticated");
      stopTimer();
      const delay = Math.max(fresh.expiresIn * 1000 - REFRESH_BUFFER_MS, 5000);
      timer.current = setTimeout(() => {
        void refresh(true);
      }, delay);
    });
    const unregister = registerSessionRefreshHandler((token) => {
      if (current.current?.accessToken === token) void refresh(true);
    });
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active" && accepting.current) void refresh();
    });
    void refresh(true);
    return () => {
      accepting.current = false;
      unsubscribe();
      unregister();
      subscription.remove();
      stopTimer();
    };
  }, [forget, refresh, stopTimer]);

  const login = useCallback(
    async (email: string, password: string, organizationSlug?: string) => {
      const fresh = await loginRequest({ email, password, organizationSlug });
      if (getMobileHome(fresh.user) === "restricted") {
        await logoutRequest(fresh.accessToken, fresh.refreshToken).catch(() => undefined);
        throw new Error("אין לחשבון הרשאה לממשק המובייל. יש לפנות למנהל המערכת.");
      }
      // An explicit login replaces the previous local session only after success.
      accepting.current = false;
      stopTimer();
      await stopBackgroundShiftTracking().catch(() => undefined);
      await clearStoredMobileSession();
      current.current = null;
      nextAttempt.current = 0;
      accepting.current = true;
      await saveLoginSession(fresh);
    },
    [stopTimer],
  );

  const user = session?.user ?? null;
  const accessToken = session?.accessToken ?? null;
  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      accessToken,
      login,
      logout: forget,
      isTechnician: getMobileHome(user) === "technician",
    }),
    [status, user, accessToken, login, forget],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

export type { AuthSession };
