# AWS foundation runbook

The stack `CertqrFoundation` holds the account-wide guardrails: a 10 USD monthly budget, cost anomaly detection and the GitHub deploy role. The operator deploys it from their own machine. Commands are for PowerShell 7, run from the repository root.

## Before the first deploy

1. Use the dedicated account `certqr` (`778355769242`). Its root user has MFA, where it has root credentials, and no access key.
2. Configure the sign-in profile once: `aws configure sso --profile certqr-admin`.
3. Create the GitHub environments **before** the role exists (repository Settings, Environments). A workflow that names a missing environment creates it with no protection rules.
   - `dev`: deployment branches limited to `main`.
   - `prod`: deployment branches limited to `main`, with a required reviewer. The reviewer does not protect `prod` resources on its own; see ADR 0004.
4. Enable Cost Explorer: in the **management account** of the AWS Organization, open Billing and Cost Management, Cost Explorer. AWS can take up to 24 hours to prepare the data.
5. Check that `certqr` has no AWS services anomaly monitor yet. AWS may have created a default one, and an account may allow only one (neither is confirmed in the AWS documentation). If one is listed, delete it under Cost Anomaly Detection, Cost monitors.

   ```powershell
   aws ce get-anomaly-monitors --profile certqr-admin
   ```

## Prepare the shell

Do this in every new terminal. The budget email is never committed.

```powershell
aws sso login --profile certqr-admin
$env:AWS_PROFILE = 'certqr-admin'
$env:BUDGET_EMAIL = Read-Host 'Budget alert email'
```

## Bootstrap, once per account and region

```powershell
pnpm --filter infra exec cdk bootstrap aws://778355769242/ap-southeast-2
```

## First deploy

Review the IAM changes that CDK lists before you accept them.

```powershell
pnpm --filter infra exec cdk deploy CertqrFoundation
aws iam get-role --role-name certqr-github-deploy --query 'Role.Arn' --output text
gh variable set AWS_DEPLOY_ROLE_ARN --body '<role arn>'
```

## After the first deploy from GitHub Actions

The trust policy also lists names-only subjects, which someone else could match if the repository name were ever reused. Remove them once the ID form is proven.

1. In CloudTrail, Event history, region `ap-southeast-2`, open the first successful `AssumeRoleWithWebIdentity` event and read the subject (`userIdentity.userName`).
2. If it has the ID form (`repo:anh-trinh@13479665/certqr@1485398900:...`), remove the names-only form from `githubSubjects()` in `infra/lib/foundation-stack.ts` and from its test, in a pull request.
3. Deploy `CertqrFoundation` again.

## Activate the cost allocation tags

Do this in the **management account** of the AWS Organization, not in `certqr`: Billing and Cost Management, Cost allocation tags, select `project`, `environment` and `owner`, then Activate. A tag can take up to 24 hours to appear.

## Change the budget email

Every deploy sends alerts to the value of `BUDGET_EMAIL` at that moment.

1. Prepare the shell with the new address.
2. Check the change. The budget is shown as a replacement, and the anomaly subscription as an update.

   ```powershell
   pnpm --filter infra exec cdk diff CertqrFoundation
   ```

3. Deploy.

   ```powershell
   pnpm --filter infra exec cdk deploy CertqrFoundation
   ```

4. In the console, confirm that Budgets and Cost Anomaly Detection both list the new address.

## Troubleshooting

- **The anomaly monitor fails to create.** Repeat steps 4 and 5 of "Before the first deploy", then deploy again.
- **`Set BUDGET_EMAIL to the address that gets cost alerts.`** The variable is missing or is not an email address. Prepare the shell again.
- **GitHub Actions cannot assume the role.** Check that the job declares `environment: dev` or `environment: prod` and `permissions: id-token: write`. Then compare the `sub` claim of the failed run (CloudTrail, `AssumeRoleWithWebIdentity`) with the subjects in the role's trust policy.
