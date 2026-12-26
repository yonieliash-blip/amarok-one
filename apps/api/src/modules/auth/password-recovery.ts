import {
  createRecoveryToken,
  recoveryTokenMatchesAccount,
  verifyRecoveryToken,
  type RecoveryAccount,
} from "./password-recovery-token.js";

export interface RecoveryRepository {
  findByEmail(email: string): Promise<RecoveryAccount | null>;
  findById(id: string): Promise<RecoveryAccount | null>;
  replacePassword(account: RecoveryAccount, newHash: string): Promise<boolean>;
}

interface RecoveryOptions {
  secret: string;
  webOrigin: string;
  repository: RecoveryRepository;
  hashPassword(password: string): Promise<string>;
  sendEmail(to: string, link: string): Promise<void>;
  now?: () => Date;
}

export function createPasswordRecovery(options: RecoveryOptions) {
  const now = options.now ?? (() => new Date());
  return {
    async sendLink(email: string): Promise<void> {
      const account = await options.repository.findByEmail(email.trim().toLowerCase());
      if (!account) return;
      const token = await createRecoveryToken(options.secret, account, now());
      const link = new URL("/password-recovery", options.webOrigin);
      // A fragment is not sent to web servers or included in HTTP referrers.
      link.hash = new URLSearchParams({ token }).toString();
      await options.sendEmail(account.email, link.toString());
    },

    async complete(token: string, password: string): Promise<boolean> {
      const claims = await verifyRecoveryToken(options.secret, token, now());
      if (!claims) return false;
      const account = await options.repository.findById(claims.userId);
      if (!account || !recoveryTokenMatchesAccount(options.secret, claims, account)) {
        return false;
      }
      const newHash = await options.hashPassword(password);
      // Recheck the expiration after the deliberately expensive password hash.
      if (!(await verifyRecoveryToken(options.secret, token, now()))) return false;
      // Repository must perform a conditional atomic update and revoke refresh tokens.
      return options.repository.replacePassword(account, newHash);
    },
  };
}

const WINDOW_MS = 15 * 60 * 1000;

/** Bounded, single-instance throttle. Unknown and existing accounts use the same budget. */
export function createRecoveryThrottle(now = () => Date.now()) {
  let windowEnds = 0;
  let total = 0;
  const perEmail = new Map<string, number>();
  return (email: string): boolean => {
    const time = now();
    if (time >= windowEnds) {
      windowEnds = time + WINDOW_MS;
      total = 0;
      perEmail.clear();
    }
    if (total >= 60) return false;
    total += 1;
    const key = email.trim().toLowerCase();
    const count = perEmail.get(key) ?? 0;
    if (count >= 3) return false;
    perEmail.set(key, count + 1);
    return true;
  };
}
