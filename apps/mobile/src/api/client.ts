import type { ApiError, ApiResponse } from "@amarok-one/types";
import { env } from "../config/env";

export class ApiRequestError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

export function isApiRequestError(error: unknown): error is ApiRequestError {
  return error instanceof ApiRequestError;
}

type RefreshHandler = (accessToken: string) => void;
let refreshHandler: RefreshHandler | undefined;

export function registerSessionRefreshHandler(handler: RefreshHandler): () => void {
  refreshHandler = handler;
  return () => {
    if (refreshHandler === handler) refreshHandler = undefined;
  };
}

function isDevelopmentBuild(): boolean {
  return process.env.NODE_ENV !== "production";
}

async function parseErrorResponse(response: Response): Promise<ApiRequestError> {
  try {
    const payload = (await response.json()) as ApiError;
    return new ApiRequestError(
      payload.code ?? "REQUEST_FAILED",
      payload.message ?? `Request failed with status ${response.status}`,
      response.status,
      payload.details,
    );
  } catch {
    return new ApiRequestError(
      "REQUEST_FAILED",
      `Request failed with status ${response.status}`,
      response.status,
    );
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { accessToken?: string } = {},
): Promise<ApiResponse<T>> {
  const { accessToken, headers, ...rest } = options;

  if (!env.isApiConfigured && !isDevelopmentBuild()) {
    throw new ApiRequestError(
      "API_NOT_CONFIGURED",
      "שרת האפליקציה אינו מוגדר. יש לפנות למנהל המערכת.",
      0,
    );
  }

  const url = `${env.apiUrl}${path}`;

  let response: Response;
  try {
    response = await fetch(url, {
      ...rest,
      headers: {
        "Content-Type": "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...headers,
      },
    });
  } catch {
    throw new ApiRequestError(
      "NETWORK_UNAVAILABLE",
      "לא ניתן להתחבר לשרת האפליקציה. יש לבדוק את החיבור לאינטרנט ולנסות שוב.",
      0,
    );
  }

  // Notify the session provider, but never replay a mutation automatically.
  if (
    accessToken &&
    !path.startsWith("/auth/") &&
    (response.status === 401 || response.headers.get("X-Permissions-Stale") === "true")
  ) {
    refreshHandler?.(accessToken);
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  if (response.status === 204) {
    return { data: undefined as T };
  }

  return (await response.json()) as ApiResponse<T>;
}
