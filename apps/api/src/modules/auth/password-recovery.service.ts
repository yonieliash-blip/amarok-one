import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import type { Prisma } from "@prisma/client";
import { env } from "../../env.js";
import { AppError, badRequest } from "../../lib/errors.js";
import { hashPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import { runWithoutTenantIsolation } from "../../lib/tenant-context.js";
import { createPasswordRecovery, createRecoveryThrottle } from "./password-recovery.js";
import type { RecoveryAccount } from "./password-recovery-token.js";

const activeMember = {
  deletedAt: null,
  status: "ACTIVE" as const,
  organization: { deletedAt: null },
  primaryRole: { deletedAt: null },
};

const activeAccount: Prisma.UserWhereInput = {
  isActive: true,
  deletedAt: null,
  passwordHash: { not: null },
  organizationMembers: { some: activeMember },
};

const selectAccount = { id: true, email: true, passwordHash: true } as const;

function eligibleAccount(
  account: { id: string; email: string; passwordHash: string | null } | null,
): RecoveryAccount | null {
  return account?.passwordHash
    ? { id: account.id, email: account.email, passwordHash: account.passwordHash }
    : null;
}

async function findAccount(where: Prisma.UserWhereInput) {
  const account = await runWithoutTenantIsolation(() =>
    prisma.user.findFirst({
      where: { AND: [activeAccount, where] },
      select: selectAccount,
    }),
  );
  return eligibleAccount(account);
}

function getConfiguredRecovery() {
  if (process.env.PASSWORD_RECOVERY_ENABLED !== "true") return null;
  const secret = process.env.PASSWORD_RECOVERY_SECRET?.trim();
  const sender = process.env.PASSWORD_RECOVERY_FROM_EMAIL?.trim();
  const webOrigin = process.env.PASSWORD_RECOVERY_WEB_ORIGIN?.trim();
  const region = process.env.AWS_REGION?.trim();
  // Use the dedicated SES principal; never fall back to the shared S3 identity.
  const accessKeyId = process.env.PASSWORD_RECOVERY_AWS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.PASSWORD_RECOVERY_AWS_SECRET_ACCESS_KEY?.trim();

  // Initial rollout is explicitly restricted to Staging. Invalid config fails closed.
  if (
    !secret ||
    secret.length < 32 ||
    secret === env.JWT_SECRET ||
    secret === env.JWT_REFRESH_SECRET ||
    !sender ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sender) ||
    webOrigin !== "https://staging.amarok-ce.com" ||
    !env.CORS_ORIGIN.includes(webOrigin) ||
    !region ||
    !accessKeyId ||
    !secretAccessKey ||
    accessKeyId === process.env.AWS_ACCESS_KEY_ID?.trim()
  ) {
    console.warn("Password recovery is disabled: configuration is incomplete or invalid.");
    return null;
  }

  const ses = new SESv2Client({
    region,
    maxAttempts: 1,
    credentials: { accessKeyId, secretAccessKey },
  });
  return createPasswordRecovery({
    secret,
    webOrigin,
    hashPassword,
    repository: {
      findByEmail: (email) => findAccount({ email }),
      findById: (id) => findAccount({ id }),
      replacePassword: async (account, newHash) =>
        runWithoutTenantIsolation(() =>
          prisma.$transaction(async (tx) => {
            // The current hash and email make this a single-use compare-and-swap.
            // The row is locked by the update; session issuance uses the same row lock.
            const changed = await tx.user.updateMany({
              where: {
                AND: [
                  activeAccount,
                  { id: account.id, email: account.email, passwordHash: account.passwordHash },
                ],
              },
              data: { passwordHash: newHash },
            });
            if (changed.count !== 1) return false;
            await tx.refreshToken.updateMany({
              where: { userId: account.id, revokedAt: null },
              data: { revokedAt: new Date() },
            });
            const members = await tx.organizationMember.findMany({
              where: { userId: account.id, ...activeMember },
              select: { organizationId: true },
            });
            await tx.auditLog.createMany({
              data: members.map((member) => ({
                organizationId: member.organizationId,
                actorId: null,
                entityType: "User",
                entityId: account.id,
                action: "auth.password_recovered",
              })),
            });
            return true;
          }),
        ),
    },
    async sendEmail(to, link) {
      await ses.send(
        new SendEmailCommand({
          FromEmailAddress: sender,
          Destination: { ToAddresses: [to] },
          Content: {
            Simple: {
              Subject: { Charset: "UTF-8", Data: "AMAROK ONE – איפוס סיסמה" },
              Body: {
                Text: {
                  Charset: "UTF-8",
                  Data:
                    "התקבלה בקשה לאיפוס סיסמה לחשבונך ב־AMAROK ONE (סביבת בדיקה).\n" +
                    "לבחירת סיסמה חדשה, פתח את הקישור הבא בתוך 15 דקות:\n" +
                    link +
                    "\nאם לא ביקשת איפוס, ניתן להתעלם מההודעה. אין לשלוח את הקישור לאדם אחר.",
                },
              },
            },
          },
        }),
        { abortSignal: AbortSignal.timeout(10_000) },
      );
    },
  });
}

const recovery = getConfiguredRecovery();
const allowRequest = createRecoveryThrottle();
let pending = 0;

function requireRecovery() {
  if (!recovery) {
    throw new AppError("RECOVERY_UNAVAILABLE", "Password recovery is unavailable", 503);
  }
  return recovery;
}

export function requestPasswordRecovery(email: string): void {
  const service = requireRecovery();
  // Keep the HTTP response independent of account existence and SES delivery timing.
  // This small staging queue is not durable across a process restart.
  if (!allowRequest(email) || pending >= 8) return;
  pending += 1;
  setImmediate(() => {
    void service
      .sendLink(email)
      .catch(() => console.warn("Password recovery delivery failed."))
      .finally(() => {
        pending -= 1;
      });
  });
}

export async function completePasswordRecovery(token: string, password: string): Promise<void> {
  if (!(await requireRecovery().complete(token, password))) {
    throw badRequest("The recovery link is invalid, expired or already used");
  }
}
