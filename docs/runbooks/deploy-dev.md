# Deploy dev runbook

The workflow `.github/workflows/deploy-dev.yml` deploys the `dev` stage. Commands are for PowerShell 7, run from the repository root.

## What the workflow does

It runs on every push to `main`, and on demand. Only one run deploys at a time, and a running deploy is never cancelled.

1. Installs the dependencies in the lockfile.
2. Builds the web app, before the AWS credentials are loaded. This does not isolate the build: the job has `id-token: write`, so any step in it can request its own credentials.
3. Assumes the role in the variable `AWS_DEPLOY_ROLE_ARN` through OpenID Connect. No AWS key is stored in GitHub.
4. Deploys the stacks in `Dev/*`:
   - `Dev-CertqrData`: the table `certqr-dev-main`.
   - `Dev-CertqrEdge`: the private web bucket and its CloudFront distribution.
   - `Dev-CertqrAuth`: the staff user pool.
5. Writes the web app's `config.json` from the stack outputs with `infra/scripts/web-config.mjs`.
6. Uploads the web app, then invalidates `/index.html` and `/config.json`. Files from earlier builds stay in the bucket, for pages that are still open.
7. Runs `infra/scripts/smoke-dev.mjs`, which fails unless the table is `ACTIVE` with point-in-time recovery `ENABLED`, and the app page answers 200 with its security headers (threat T17).

It never deploys `CertqrFoundation`. The `BUDGET_EMAIL` in the workflow is a placeholder that only lets the app synthesise.

## Find the web address

The output `AppUrl` of `Dev-CertqrEdge` is the address of the web app.

```powershell
aws cloudformation describe-stacks --stack-name Dev-CertqrEdge --query "Stacks[0].Outputs" --region ap-southeast-2 --profile certqr-admin
```

## When the deploy role changes

The workflow cannot update its own role. After a change to `CertqrFoundation`, deploy it from your machine **before** you merge, from the branch that holds the change. The steps that use the role, the web upload and the smoke test, need this for their first run.

Prepare the shell as in the [AWS foundation runbook](aws-foundation.md#prepare-the-shell), then:

```powershell
pnpm install --frozen-lockfile
pnpm --filter infra exec cdk deploy CertqrFoundation
```

## Watch or re-run

```powershell
gh run list --workflow deploy-dev.yml --limit 5
gh run watch
```

To deploy the current `main` again:

```powershell
gh workflow run deploy-dev.yml --ref main
```

Re-running an old run (`gh run rerun`) deploys the old commit of that run. Use it only for the latest run.

## Roll back

1. Revert the commit on a new branch: `git revert <sha>`.
2. Open a pull request and merge it. The workflow deploys the reverted code.

A revert restores the template, not everything it did:

- `cdk deploy` does not delete a stack that the code no longer defines.
- A revert does not bring data back. In `dev`, a change that removes or renames the table deletes the old one. Because point-in-time recovery is on, DynamoDB [keeps a system backup](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/PointInTimeRecovery_Howitworks.html) of a deleted table for 35 days, named `certqr-dev-main$DeletedTableBackup`, which you can restore into a new table.

## When it fails

- **The job does not start, or the environment refuses it.** The `dev` environment allows `main` only. Check the branch of the run.
- **The role cannot be assumed.** Check `gh variable list` for `AWS_DEPLOY_ROLE_ARN`, and that the job still declares `environment: dev` and `id-token: write`. Then see [Troubleshooting](aws-foundation.md#troubleshooting).
- **`cdk deploy` cannot assume a `cdk-hnb659fds-*` role.** Check that the account is bootstrapped and that the bootstrap role trusts the account `778355769242`:

  ```powershell
  aws iam get-role --role-name cdk-hnb659fds-deploy-role-778355769242-ap-southeast-2 --query 'Role.AssumeRolePolicyDocument' --profile certqr-admin
  ```

- **CloudFormation reports that `certqr-dev-main` already exists.** A table with that name exists outside the stack. Check that it holds nothing you need before you delete it.
- **The upload, the invalidation or the smoke step reports `AccessDenied` or `AccessDeniedException`.** The deployed role is older than the code. Follow [When the deploy role changes](#when-the-deploy-role-changes), then re-run.
- **The config step reports `cdk deploy gave no usable <name>`.** A stack no longer has that output. Compare the outputs of `Dev-CertqrEdge` and `Dev-CertqrAuth` with `infra/scripts/web-config.mjs`.
- **The smoke step reports `wrong or missing headers`.** Compare the response headers of the app address with `securityHeaders` in `infra/lib/edge-stack.ts`.
- **The smoke step prints another table status.** Open the table in the DynamoDB console, region `ap-southeast-2`, and read the events of the stack `Dev-CertqrData`.
