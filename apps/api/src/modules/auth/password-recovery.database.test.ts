import { afterAll, describe, expect, it, vi } from "vitest";

const databaseUrl = "postgresql://fixture:fixture@127.0.0.1:5432/recovery_fixture?schema=public";
const enabled = process.env.RUN_PASSWORD_RECOVERY_FIXTURE === "1";
const deliveries = vi.hoisted(() => [] as Array<{ to: string; text: string }>);
const sesOptions = vi.hoisted(() => [] as unknown[]);

vi.mock("@aws-sdk/client-sesv2", () => ({
  SendEmailCommand: class {
    constructor(
      readonly input: {
        Destination: { ToAddresses: string[] };
        Content: { Simple: { Body: { Text: { Data: string } } } };
      },
    ) {}
  },
  SESv2Client: class {
    constructor(options: unknown) {
      sesOptions.push(options);
    }
    async send(command: {
      input: {
        Destination: { ToAddresses: string[] };
        Content: { Simple: { Body: { Text: { Data: string } } } };
      };
    }) {
      deliveries.push({
        to: command.input.Destination.ToAddresses[0]!,
        text: command.input.Content.Simple.Body.Text.Data,
      });
      return { MessageId: "fixture-only" };
    }
  },
}));

describe.skipIf(!enabled)("password recovery against disposable PostgreSQL", () => {
  let disconnect: (() => Promise<void>) | undefined;

  afterAll(async () => {
    await disconnect?.();
  });

  it("changes only the verified account, revokes old refresh sessions and rejects replay", async () => {
    // Never run on a real AMAROK database, even if this test is enabled by mistake.
    if (
      process.env.CI !== "true" ||
      process.env.DATABASE_URL !== databaseUrl ||
      process.env.NODE_ENV !== "test"
    ) {
      throw new Error("Disposable CI fixture database required");
    }

    // These are inert placeholders; the SES module above is mocked.
    process.env.PASSWORD_RECOVERY_AWS_ACCESS_KEY_ID = "fixture-ses-id";
    process.env.PASSWORD_RECOVERY_AWS_SECRET_ACCESS_KEY = "fixture-ses-secret";
    const { prisma } = await import("../../lib/prisma.js");
    const { runWithoutTenantIsolation } = await import("../../lib/tenant-context.js");
    const { hashPassword, verifyPassword } = await import("../../lib/password.js");
    const { login, refreshSession } = await import("./auth.service.js");
    const { requestPasswordRecovery, completePasswordRecovery } =
      await import("./password-recovery.service.js");
    disconnect = () => prisma.$disconnect();
    expect(sesOptions).toEqual([
      expect.objectContaining({
        credentials: { accessKeyId: "fixture-ses-id", secretAccessKey: "fixture-ses-secret" },
        maxAttempts: 1,
      }),
    ]);

    const originalPassword = "fixture-original-passphrase";
    const newPassword = "fixture-replacement-passphrase";
    const oldHash = await hashPassword(originalPassword);

    const setup = await runWithoutTenantIsolation(async () => {
      const org = await prisma.organization.create({
        data: { name: "Recovery Fixture", slug: "recovery-fixture" },
      });
      const role = await prisma.role.create({
        data: { organizationId: org.id, name: "Read only", slug: "read-only" },
      });
      const first = await prisma.user.create({
        data: {
          email: "first@example.test",
          displayName: "Fixture First",
          passwordHash: oldHash,
        },
      });
      const second = await prisma.user.create({
        data: {
          email: "second@example.test",
          displayName: "Fixture Second",
          passwordHash: oldHash,
        },
      });
      await prisma.organizationMember.createMany({
        data: [first, second].map((user) => ({
          userId: user.id,
          organizationId: org.id,
          primaryRoleId: role.id,
        })),
      });
      return { org, first, second };
    });

    const oldSession = await login({ email: setup.first.email, password: originalPassword });
    const unaffectedSession = await login({
      email: setup.second.email,
      password: originalPassword,
    });
    requestPasswordRecovery(setup.first.email);
    requestPasswordRecovery("unknown@example.test");

    await vi.waitFor(() => expect(deliveries).toHaveLength(1), { timeout: 5000 });
    expect(deliveries[0]!.to).toBe(setup.first.email);
    const link = deliveries[0]!.text.match(
      /https:\/\/staging\.amarok-ce\.com\/password-recovery#[^\s]+/,
    )?.[0];
    expect(link).toBeTruthy();
    const token = new URLSearchParams(new URL(link!).hash.slice(1)).get("token");
    expect(token).toBeTruthy();

    const results = await Promise.allSettled([
      completePasswordRecovery(token!, newPassword),
      completePasswordRecovery(token!, newPassword),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);

    await expect(login({ email: setup.first.email, password: originalPassword })).rejects.toThrow();
    await expect(refreshSession({ refreshToken: oldSession.refreshToken })).rejects.toThrow();
    await expect(completePasswordRecovery(token!, originalPassword)).rejects.toThrow();

    const freshSession = await login({ email: setup.first.email, password: newPassword });
    expect(freshSession.user.id).toBe(setup.first.id);
    expect(freshSession.user.organization.id).toBe(setup.org.id);
    const unaffected = await refreshSession({ refreshToken: unaffectedSession.refreshToken });
    expect(unaffected.user.id).toBe(setup.second.id);

    const stored = await prisma.user.findUniqueOrThrow({ where: { id: setup.second.id } });
    expect(stored.passwordHash).toBe(oldHash);
    expect(await verifyPassword(originalPassword, stored.passwordHash!)).toBe(true);

    const audit = await runWithoutTenantIsolation(async () =>
      prisma.auditLog.findMany({ where: { action: "auth.password_recovered" } }),
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]!.entityId).toBe(setup.first.id);
    expect(audit[0]!.organizationId).toBe(setup.org.id);
    expect(deliveries).toHaveLength(1);
  }, 30000);
});
