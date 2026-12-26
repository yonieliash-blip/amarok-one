import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { createApiResponse } from "@amarok-one/utils";
import { getAuth } from "../../lib/auth-context.js";
import { jwtGuard } from "../../middleware/jwt-guard.js";
import { tenantContextMiddleware } from "../../middleware/tenant-context-middleware.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import {
  loginSchema,
  logoutSchema,
  passwordRecoveryCompleteSchema,
  passwordRecoveryRequestSchema,
  refreshTokenSchema,
  switchRoleSchema,
} from "./auth.schemas.js";
import { completePasswordRecovery, requestPasswordRecovery } from "./password-recovery.service.js";
import { getCurrentUser, login, logout, refreshSession, switchRole } from "./auth.service.js";

const AUTH_RATE_LIMIT = rateLimit("auth", { windowMs: 60_000, max: 10 });

export const authRoutes = new Hono()
  .post(
    "/password-recovery/request",
    rateLimit("password-recovery-request", { windowMs: 15 * 60_000, max: 10 }),
    zValidator("json", passwordRecoveryRequestSchema),
    (context) => {
      requestPasswordRecovery(context.req.valid("json").email);
      context.header("Cache-Control", "no-store");
      return context.body(null, 204);
    },
  )
  .post(
    "/password-recovery/complete",
    rateLimit("password-recovery-complete", { windowMs: 15 * 60_000, max: 10 }),
    zValidator("json", passwordRecoveryCompleteSchema),
    async (context) => {
      const { token, password } = context.req.valid("json");
      await completePasswordRecovery(token, password);
      context.header("Cache-Control", "no-store");
      return context.body(null, 204);
    },
  )
  .post("/login", AUTH_RATE_LIMIT, zValidator("json", loginSchema), async (context) => {
    const body = context.req.valid("json");
    const session = await login(body);
    return context.json(createApiResponse(session));
  })
  .post("/refresh", AUTH_RATE_LIMIT, zValidator("json", refreshTokenSchema), async (context) => {
    const body = context.req.valid("json");
    const session = await refreshSession(body);
    return context.json(createApiResponse(session));
  })
  .post("/logout", jwtGuard, tenantContextMiddleware, async (context) => {
    const auth = getAuth(context);
    const raw = await context.req.json().catch(() => ({}));
    const body = logoutSchema.parse(raw);
    await logout(auth.user.sub, body);
    return context.body(null, 204);
  })
  .get("/me", jwtGuard, tenantContextMiddleware, async (context) => {
    const auth = getAuth(context);
    const user = await getCurrentUser(auth.user.sub, auth.user.organizationId);
    return context.json(createApiResponse(user));
  })
  .post(
    "/switch-role",
    jwtGuard,
    tenantContextMiddleware,
    zValidator("json", switchRoleSchema),
    async (context) => {
      const auth = getAuth(context);
      const body = context.req.valid("json");
      const session = await switchRole(
        auth.user.sub,
        auth.user.organizationId,
        body,
        auth.user.exp,
      );
      return context.json(createApiResponse(session));
    },
  );
