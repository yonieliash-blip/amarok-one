import AsyncStorage from "@react-native-async-storage/async-storage";
import { submitTrackedLocations, type TrackedLocation } from "../api/attendance";
import { isApiRequestError } from "../api/client";
import { refreshStoredSession } from "../auth/session-refresh";
import { readStoredAuthSession, readShiftTrackingSession } from "../auth/session-storage";

const QUEUE_KEY = "@amarok/shift-location-queue";
const MAX_QUEUED_POINTS = 500;

async function readQueue(): Promise<TrackedLocation[]> {
  const value = await AsyncStorage.getItem(QUEUE_KEY);
  return value ? (JSON.parse(value) as TrackedLocation[]) : [];
}

async function writeQueue(points: TrackedLocation[]): Promise<void> {
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(points.slice(-MAX_QUEUED_POINTS)));
}

export async function enqueueTrackedLocations(points: TrackedLocation[]): Promise<void> {
  if (points.length === 0) return;
  await writeQueue([...(await readQueue()), ...points]);
}

export async function flushTrackedLocations(
  organizationId: string,
  accessToken: string,
  workDayStartedAt?: string,
): Promise<number> {
  const minimumTime = workDayStartedAt ? new Date(workDayStartedAt).getTime() : 0;
  const points = (await readQueue()).filter(
    (point) => new Date(point.recordedAt).getTime() >= minimumTime,
  );
  if (points.length === 0) return 0;
  await submitTrackedLocations(organizationId, accessToken, points);
  const submitted = new Set(
    points.map((point) => `${point.recordedAt}:${point.latitude}:${point.longitude}`),
  );
  const remaining = (await readQueue()).filter(
    (point) => !submitted.has(`${point.recordedAt}:${point.latitude}:${point.longitude}`),
  );
  await writeQueue(remaining);
  return points.length;
}

/**
 * Runs inside Expo's background location task. The session is kept in the
 * platform secure store so queued points can be delivered without requiring
 * the foreground React tree to be alive. Network or authorization failures
 * intentionally leave the queue intact for the next location callback.
 */
export async function flushBackgroundTrackedLocations(): Promise<number> {
  const tracking = await readShiftTrackingSession();
  const stored = await readStoredAuthSession();
  // Legacy tracking records are not rebound silently to a different account.
  if (
    !tracking?.userId ||
    !stored ||
    stored.userId !== tracking.userId ||
    stored.organizationId !== tracking.organizationId
  )
    return 0;
  const scope = { userId: tracking.userId, organizationId: tracking.organizationId };

  try {
    return await flushTrackedLocations(
      tracking.organizationId,
      stored.accessToken ?? tracking.accessToken,
      tracking.workDayStartedAt,
    );
  } catch (error) {
    if (!isApiRequestError(error) || error.status !== 401) throw error;
  }

  const session = await refreshStoredSession(scope, stored.accessToken ?? tracking.accessToken);
  if (
    !session ||
    !session.user.permissions.some((permission) => permission.slug === "my_attendance:write")
  )
    return 0;

  // The workday may have ended or logout may have happened during rotation.
  const current = await readShiftTrackingSession();
  const currentStored = await readStoredAuthSession();
  if (
    !current ||
    current.userId !== tracking.userId ||
    current.organizationId !== tracking.organizationId ||
    current.workDayStartedAt !== tracking.workDayStartedAt ||
    currentStored?.refreshToken !== session.refreshToken
  )
    return 0;
  return flushTrackedLocations(
    tracking.organizationId,
    session.accessToken,
    tracking.workDayStartedAt,
  );
}
