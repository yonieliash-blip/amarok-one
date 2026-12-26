import { describe, expect, it, vi } from "vitest";
import { createPasswordRecovery, createRecoveryThrottle } from "./password-recovery.js";
import type { RecoveryAccount } from "./password-recovery-token.js";

function fixture() {
  let account: RecoveryAccount = {
    id: "00000000-0000-4000-8000-000000000001",
    email: "fixture@example.test",
    passwordHash: "old-fixture-hash",
  };
  const untouched = { id: "another-user", passwordHash: "another-fixture-hash" };
  const sendEmail = vi.fn(async (_email: string, _link: string) => {});
  const replacePassword = vi.fn(async (expected: RecoveryAccount, newHash: string) => {
    if (
      expected.id !== account.id ||
      expected.email !== account.email ||
      expected.passwordHash !== account.passwordHash
    ) {
      return false;
    }
    account = { ...account, passwordHash: newHash };
    return true;
  });
  const service = createPasswordRecovery({
    secret: "fixture-only-recovery-key-with-at-least-32-characters",
    webOrigin: "https://staging.example.test",
    repository: {
      findByEmail: async (email) => (email === account.email ? { ...account } : null),
      findById: async (id) => (id === account.id ? { ...account } : null),
      replacePassword,
    },
    sendEmail,
    hashPassword: async (password) => "fixture-hash-" + password,
    now: () => new Date("2026-01-01T00:00:00Z"),
  });
  function sentToken(index = 0): string {
    return new URLSearchParams(new URL(sendEmail.mock.calls[index]![1]).hash.slice(1)).get(
      "token",
    )!;
  }
  return { service, sendEmail, replacePassword, sentToken, account: () => account, untouched };
}

describe("password recovery flow", () => {
  it("only sends to the registered account and uses the trusted origin and fragment", async () => {
    const f = fixture();
    await f.service.sendLink("  FIXTURE@EXAMPLE.TEST ");
    await f.service.sendLink("unknown@example.test");
    expect(f.sendEmail).toHaveBeenCalledTimes(1);
    const [email, link] = f.sendEmail.mock.calls[0]!;
    expect(email).toBe("fixture@example.test");
    expect(new URL(link).origin).toBe("https://staging.example.test");
    expect(new URL(link).pathname).toBe("/password-recovery");
    expect(new URL(link).search).toBe("");
    expect(f.sentToken()).toBeTruthy();
    expect(f.replacePassword).not.toHaveBeenCalled();
  });

  it("changes only the bound account once and invalidates other outstanding links", async () => {
    const f = fixture();
    await f.service.sendLink("fixture@example.test");
    await f.service.sendLink("fixture@example.test");
    expect(await f.service.complete(f.sentToken(), "new-fixture-password")).toBe(true);
    expect(await f.service.complete(f.sentToken(), "another-password")).toBe(false);
    expect(await f.service.complete(f.sentToken(1), "another-password")).toBe(false);
    expect(f.account().passwordHash).toBe("fixture-hash-new-fixture-password");
    expect(f.untouched.passwordHash).toBe("another-fixture-hash");
  });

  it("accepts at most one simultaneous redemption of a single link", async () => {
    const f = fixture();
    await f.service.sendLink("fixture@example.test");
    const results = await Promise.all([
      f.service.complete(f.sentToken(), "first-fixture-password"),
      f.service.complete(f.sentToken(), "second-fixture-password"),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("does not perform a write for invalid tokens", async () => {
    const f = fixture();
    expect(await f.service.complete("invalid-token", "new-fixture-password")).toBe(false);
    expect(f.replacePassword).not.toHaveBeenCalled();
  });

  it("limits requests per email and across all accounts, then resets the window", () => {
    let now = 1;
    const allow = createRecoveryThrottle(() => now);
    for (let i = 0; i < 3; i++) expect(allow("fixture@example.test")).toBe(true);
    expect(allow("FIXTURE@example.test")).toBe(false);
    for (let i = 0; i < 56; i++) expect(allow("fixture" + i + "@example.test")).toBe(true);
    expect(allow("extra@example.test")).toBe(false);
    now += 15 * 60 * 1000;
    expect(allow("fixture@example.test")).toBe(true);
  });
});
