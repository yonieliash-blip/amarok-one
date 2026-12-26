import { describe, expect, it } from "vitest";
import {
  createRecoveryToken,
  RECOVERY_TTL_SECONDS,
  recoveryTokenMatchesAccount,
  verifyRecoveryToken,
} from "./password-recovery-token.js";

const secret = "fixture-only-recovery-key-with-at-least-32-characters";
const now = new Date("2026-01-01T00:00:00Z");
const account = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "fixture@example.test",
  passwordHash: "fixture-old-password-hash",
};

describe("password recovery tokens", () => {
  it("binds a signed token to the intended account without exposing its email or hash", async () => {
    const token = await createRecoveryToken(secret, account, now);
    const claims = await verifyRecoveryToken(secret, token, now);
    expect(claims).not.toBeNull();
    expect(recoveryTokenMatchesAccount(secret, claims!, account)).toBe(true);
    const payload = Buffer.from(token.split(".")[1]!, "base64url").toString("utf8");
    expect(payload).not.toContain(account.email);
    expect(payload).not.toContain(account.passwordHash);
  });

  it("expires after fifteen minutes", async () => {
    const token = await createRecoveryToken(secret, account, now);
    expect(
      await verifyRecoveryToken(
        secret,
        token,
        new Date(now.getTime() + (RECOVERY_TTL_SECONDS - 1) * 1000),
      ),
    ).not.toBeNull();
    expect(
      await verifyRecoveryToken(
        secret,
        token,
        new Date(now.getTime() + RECOVERY_TTL_SECONDS * 1000),
      ),
    ).toBeNull();
  });

  it("rejects altered signatures, wrong keys and non-recovery tokens", async () => {
    const token = await createRecoveryToken(secret, account, now);
    const parts = token.split(".");
    parts[2] = (parts[2]!.startsWith("A") ? "B" : "A") + parts[2]!.slice(1);
    expect(await verifyRecoveryToken(secret, parts.join("."), now)).toBeNull();
    expect(await verifyRecoveryToken(secret + "-wrong", token, now)).toBeNull();
    expect(await verifyRecoveryToken(secret, "not-a-token", now)).toBeNull();
  });

  it("invalidates every older link after a password or email change", async () => {
    const token = await createRecoveryToken(secret, account, now);
    const claims = (await verifyRecoveryToken(secret, token, now))!;
    expect(
      recoveryTokenMatchesAccount(secret, claims, { ...account, passwordHash: "fixture-new-hash" }),
    ).toBe(false);
    expect(
      recoveryTokenMatchesAccount(secret, claims, { ...account, email: "other@example.test" }),
    ).toBe(false);
    expect(
      recoveryTokenMatchesAccount(secret, claims, {
        ...account,
        id: "00000000-0000-4000-8000-000000000002",
      }),
    ).toBe(false);
  });
});
