# Staging AWS OIDC bootstrap

This is a read-only identity and SES monitoring connection. It does not replace the
existing Staging deployment SSH path, enable password recovery, create IAM access
keys, or grant permissions to Management or Production.

## One-time account bootstrap

Use an authenticated administrator session in the designated AWS Staging account
only. Verify the account identity before changing IAM. Inspect existing OIDC
providers and roles before creating anything. Do not overwrite existing resources
or change their policies.

Create or reuse the GitHub OIDC provider for
`https://token.actions.githubusercontent.com` with audience
`sts.amazonaws.com`. Create a dedicated role named
`amarok-one-staging-github-monitor` with the following trust policy, replacing
`STAGING_ACCOUNT_ID` with the verified Staging account ID.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Federated": "arn:aws:iam::STAGING_ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com"
      },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub": "repo:yonieliash-blip/amarok-one:environment:staging",
          "token.actions.githubusercontent.com:repository_id": "1295979119",
          "token.actions.githubusercontent.com:repository_owner_id": "281157373",
          "token.actions.githubusercontent.com:actor_id": "281157373",
          "token.actions.githubusercontent.com:ref": "refs/heads/main",
          "token.actions.githubusercontent.com:workflow": "Staging AWS identity check"
        }
      }
    }
  ]
}
```

Attach only this inline permissions policy to the new role:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "ses:GetAccount",
      "Resource": "*",
      "Condition": {
        "StringEquals": {
          "aws:RequestedRegion": "eu-central-1"
        }
      }
    },
    {
      "Effect": "Allow",
      "Action": "iam:ListAccessKeys",
      "Resource": "arn:aws:iam::STAGING_ACCOUNT_ID:user/amarok-one-staging-password-recovery"
    }
  ]
}
```

No IAM mutation, credential creation, secret access, SES sending, infrastructure
changes, cross-account role assumption or administrator permissions are authorized
by this role. STS GetCallerIdentity does not require an identity policy grant.

In the existing GitHub environment `staging`, preserve its main-only deployment
restriction. Set non-secret environment variables `STAGING_AWS_ACCOUNT_ID` and
`STAGING_AWS_MONITOR_ROLE_ARN` to the verified account ID and new role ARN.
Do not modify unrelated environment variables or secrets. Confirm the existing
OIDC subject format and role trust before activation.

## Verification

Dispatch the workflow from main as the repository owner. It requests a 15-minute
OIDC session and prints only account status and active access-key count, not keys
or tokens. Require the marker `STAGING_OIDC_READ_ONLY_VERIFIED` and successful
workflow completion. If verification fails, do not broaden permissions or weaken
trust. Review the failure and the existing AWS policy.

The existing Lightsail application host is in a different AWS account. This role
does not authorize changes to that account. Application mail delivery still
requires a separately authorized, protected runtime identity.

References: [GitHub OIDC on AWS](https://docs.github.com/en/actions/security-for-github-actions/security-hardening-your-deployments/configuring-openid-connect-in-amazon-web-services)
and [AWS IAM condition keys](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_iam-condition-keys.html).
