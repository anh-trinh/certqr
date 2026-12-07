---
status: accepted
date: 2026-12-07
---

# Deploy from GitHub Actions with OpenID Connect

## Context and problem statement

CI has to deploy to AWS. A stored access key never expires on its own, can leak through logs or a compromised action, and has to be rotated by hand.

## Considered options

- GitHub OpenID Connect (OIDC) with a role limited to two environments
- An IAM user access key stored as a GitHub secret
- OIDC with a role limited to a branch, or to any ref of the repository

## Decision outcome

Chosen option: **OIDC with a role limited to the `dev` and `prod` environments**, because credentials are short-lived and GitHub environment rules decide who can obtain them.

- The role `certqr-github-deploy` requires the audience `sts.amazonaws.com` and an exact subject. No wildcard is used.
- The subject is listed with immutable IDs (`repo:anh-trinh@13479665/certqr@1485398900:environment:NAME`) and with names only (`repo:anh-trinh/certqr:environment:NAME`). The ID form of an environment subject is inferred from the documented branch form and is confirmed only by the first deploy.
- The role may only call `sts:AssumeRole` on the CDK bootstrap roles of this account and region, and `dynamodb:DescribeTable` and `dynamodb:DescribeContinuousBackups` on `certqr-dev-*` tables for the smoke test after a dev deploy.
- A workflow needs `permissions: id-token: write` and an `environment:` of `dev` or `prod`.

### Consequences

- Good, because no long-lived AWS key exists anywhere.
- Bad, because the role is in effect an administrator: the default CDK bootstrap lets CloudFormation act with `AdministratorAccess`. Both environments must allow `main` only, which makes the effective control **who can merge into `main`**, including changes to workflows.
- Bad, because the required reviewer on `prod` does not protect `prod` resources: a job that declares `environment: dev` gets the same role with no approval. If `prod` needs an approval gate, require a reviewer on `dev` as well, or move `prod` to its own account.
- Bad, because names can be reused after a rename or deletion. Remove the names-only subjects once a deploy has succeeded with the ID form.

## Pros and cons of the options

### Access key in a GitHub secret

- Good, because it is simple to set up.
- Bad, because it is a long-lived credential that must be rotated and can be copied.

### Branch or repository-wide subject

- Good, because no GitHub environments are needed.
- Bad, because a branch subject cannot gain a required reviewer later without changing the trust policy, and a repository-wide subject lets any branch assume the role.
