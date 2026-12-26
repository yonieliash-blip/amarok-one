import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";

export const RECOVERY_TTL_SECONDS = 15 * 60;
const PURPOSE = "amarok-one-password-recovery";

export interface RecoveryAccount {
  id: string;
  email: string;
  passwordHash: string;
}

interface RecoveryClaims {
  userId: string;
  binding: string;
}

function accountBinding(secret: string, account: RecoveryAccount): string {
  return createHmac("sha256", secret)
    .update(JSON.stringify([PURPOSE, account.id, account.email, account.passwordHash]))
    .digest("base64url");
}

export async function createRecoveryToken(
  secret: string,
  account: RecoveryAccount,
  now = new Date(),
): Promise<string> {
  const seconds = Math.floor(now.getTime() / 1000);
  return new SignJWT({ purpose: PURPOSE, binding: accountBinding(secret, account) })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(PURPOSE)
    .setAudience(PURPOSE)
    .setSubject(account.id)
    .setJti(randomUUID())
    .setIssuedAt(seconds)
    .setExpirationTime(seconds + RECOVERY_TTL_SECONDS)
    .sign(new TextEncoder().encode(secret));
}

export async function verifyRecoveryToken(
  secret: string,
  token: string,
  now = new Date(),
): Promise<RecoveryClaims | null> {
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      algorithms: ["HS256"],
      issuer: PURPOSE,
      audience: PURPOSE,
      requiredClaims: ["sub", "iat", "exp", "jti"],
      maxTokenAge: RECOVERY_TTL_SECONDS,
      currentDate: now,
    });
    if (
      payload.purpose !== PURPOSE ||
      typeof payload.sub !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.sub) ||
      typeof payload.binding !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(payload.binding)
    ) {
      return null;
    }
    return { userId: payload.sub, binding: payload.binding };
  } catch {
    return null;
  }
}

export function recoveryTokenMatchesAccount(
  secret: string,
  claims: RecoveryClaims,
  account: RecoveryAccount,
): boolean {
  if (claims.userId !== account.id) return false;
  const expected = Buffer.from(accountBinding(secret, account), "utf8");
  const actual = Buffer.from(claims.binding, "utf8");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
