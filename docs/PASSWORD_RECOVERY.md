# Password recovery — Staging only

This self-service feature does not change any account until an authorized user receives an email, follows its link, and submits a new password. It is disabled by default. Do not commit real credentials or enable it in Production as part of this rollout.

## Enablement prerequisites

- Verify the intended sender (email address or domain) in Amazon SES in the Staging account and selected AWS region. If the account is in the SES sandbox, use only verified recipient addresses. Use a dedicated, least-privileged identity with only the required SES sending permission; do not expose credentials to the web or mobile application. Verify actual delivery before enabling for users.
- Configure these variables in the protected Staging runtime configuration (never in source control):
  - PASSWORD_RECOVERY_ENABLED=true, only after the preceding checks and a reviewed rollout.
  - PASSWORD_RECOVERY_SECRET: independently generated, cryptographically random, at least 32 characters; not either JWT secret.
  - PASSWORD_RECOVERY_FROM_EMAIL: verified sender.
  - PASSWORD_RECOVERY_WEB_ORIGIN=https://staging.amarok-ce.com.
  - PASSWORD_RECOVERY_AWS_ACCESS_KEY_ID and PASSWORD_RECOVERY_AWS_SECRET_ACCESS_KEY: the dedicated SES identity; both required. The recovery client must not use the shared S3 identity. Keep existing AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY unchanged.
  - During the limited pilot, the IAM policy restricts sending to the approved mailbox; do not broaden recipients or enable for other users until separately reviewed.
- Preserve existing Staging configuration and customer data. No database migration is required. Do not change DNS without separate authorization.

## Security behavior

- POST requests return the same success response for unknown and registered email addresses; delivery is queued separately from the HTTP response. Inactive/deleted accounts and accounts without an active organization membership are not eligible.
- A dedicated HS256 token has a 15-minute expiration, an explicit purpose, issuer and audience, and a keyed binding to the current account email and password hash. The link uses a URL fragment, never a query string. The browser removes the fragment from its history as soon as the recovery page mounts.
- A conditional database update changes exactly the bound account. Older links become invalid on password or email change. Refresh-token revocation and audit records are in the same transaction. Login and refresh issuance take the same user row lock. Already-issued access tokens can remain valid for their existing short TTL; role switching cannot extend that TTL.
- The server never returns a reset token or new password to the caller. Do not log request bodies, recovery links, email content or password values.
- Per-IP, per-email and global throttles bound the single Staging instance; the bounded in-memory email dispatch queue and rate counters are not durable across restart. Before broader deployment, review shared/durable throttling and delivery queue requirements.

## Acceptance checklist

1. Unit and CI tests pass; inspect the exact diff.
2. Verify SES sender, permissions, region, sandbox status and delivery to an approved test mailbox.
3. Deploy only to Staging. Verify unchanged customer count and working login for existing users.
4. On a designated test account, request a link, verify delivery, choose a new password, sign in, and verify replay, expired links, and old refresh sessions are rejected.
5. Confirm the user-facing web flow from an iPhone. The native login link requires a separately approved new TestFlight build; the web recovery page does not.
