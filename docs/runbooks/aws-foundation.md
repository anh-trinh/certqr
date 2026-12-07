# AWS foundation runbook

The stack `CertqrFoundation` holds the account-wide guardrails: a 10 USD monthly budget, cost anomaly detection and the GitHub deploy role. The operator deploys it from their own machine. Commands are for PowerShell 7, run from the repository root.

## Before the first deploy

1. Use the dedicated account `certqr` (`778355769242`). Its root user has MFA, where it has root credentials, and no access key.
2. Configure the sign-in profile once: `aws configure sso --profile certqr-admin`.
3. Create the GitHub environments **before** the role exists (repository Settings, Environments). A workflow that names a missing environment creates it with no protection rules.
   - `dev`: deployment branches limited to `main`.
   - `prod`: deployment branches limited to `main`, with a required reviewer.

## Prepare the shell

Do this in every new terminal. The budget email is never committed.

```powershell
aws sso login --profile certqr-admin
$env:AWS_PROFILE = 'certqr-admin'
$env:BUDGET_EMAIL = 'you@example.test'   # replace with the real address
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

- **The anomaly monitor fails to create with a limit error.** An account may allow only one AWS services monitor, and AWS may already have created a default one. This is not confirmed in the AWS documentation. In Cost Anomaly Detection, Cost monitors, delete the existing services monitor, then deploy again.
- **`Set BUDGET_EMAIL to the address that gets cost alerts.`** The variable is missing or is not an email address. Prepare the shell again.
- **GitHub Actions cannot assume the role.** Check that the job declares `environment: dev` or `environment: prod` and `permissions: id-token: write`. Then compare the `sub` claim of the failed run (CloudTrail, `AssumeRoleWithWebIdentity`) with the subjects in the role's trust policy.
