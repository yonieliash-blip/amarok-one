import * as SecureStore from "expo-secure-store";
import type { AuthSession, AuthUser } from "@amarok-one/types";

const REFRESH_TOKEN_KEY = "amarok_mobile_refresh_token";
const SHIFT_TRACKING_SESSION_KEY = "amarok_mobile_shift_tracking_session";

export interface StoredAuthSession {
  refreshToken: string;
  organizationId?: string;
  userId?: string;
  accessToken?: string;
}

export interface ShiftTrackingSession {
  organizationId: string;
  userId?: string;
  workDayStartedAt: string;
  accessToken: string;
}

export async function persistSession(session: AuthSession): Promise<void> {
  const stored: StoredAuthSession = {
    refreshToken: session.refreshToken,
    organizationId: session.user.organization.id,
    userId: session.user.id,
    accessToken: session.accessToken,
  };
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, JSON.stringify(stored));
}

export async function readStoredAuthSession(): Promise<StoredAuthSession | null> {
  const raw = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
  if (!raw) return null;
  // A prior version stored the raw refresh token. Upgrade after the first refresh.
  if (!raw.startsWith("{")) return { refreshToken: raw };
  try {
    const value = JSON.parse(raw) as StoredAuthSession;
    return typeof value.refreshToken === "string" && value.refreshToken ? value : null;
  } catch {
    return null;
  }
}

export async function clearSessionStorage(): Promise<void> {
  await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
  await clearShiftTrackingSession();
}

export async function persistShiftTrackingSession(session: ShiftTrackingSession): Promise<void> {
  await SecureStore.setItemAsync(SHIFT_TRACKING_SESSION_KEY, JSON.stringify(session));
}

export async function readShiftTrackingSession(): Promise<ShiftTrackingSession | null> {
  const stored = await SecureStore.getItemAsync(SHIFT_TRACKING_SESSION_KEY);
  if (!stored) return null;
  try {
    return JSON.parse(stored) as ShiftTrackingSession;
  } catch {
    await clearShiftTrackingSession();
    return null;
  }
}

export async function clearShiftTrackingSession(): Promise<void> {
  await SecureStore.deleteItemAsync(SHIFT_TRACKING_SESSION_KEY);
}

export interface AuthState {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
}
