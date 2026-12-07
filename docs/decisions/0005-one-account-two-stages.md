---
status: accepted
date: 2026-12-07
---

# Run dev and prod in one dedicated AWS account

## Context and problem statement

CertQR needs a development stage and a production stage. It is run by one person, and its monthly budget is 10 USD.

## Considered options

- One AWS account for CertQR only, holding both stages
- One AWS account per stage
- An account shared with other projects

## Decision outcome

Chosen option: **one dedicated account, `certqr`, holding both stages**, because it keeps one bootstrap, one budget and one sign-in while still separating CertQR from other projects.

- The account is a member of the owner's AWS Organization.
- Account-wide resources live in the stack `CertqrFoundation` and are tagged `environment=shared`.
- Stage resources will be tagged and named by stage.

### Consequences

- Good, because the budget and anomaly alerts cover exactly the cost of CertQR.
- Bad, because IAM does not isolate the stages: a `dev` deployment is able to change `prod` resources. Both GitHub environments therefore allow `main` only.
- Neutral, because moving `prod` to its own account later means a second bootstrap, role and budget.

## Pros and cons of the options

### One account per stage

- Good, because the account boundary isolates the stages.
- Bad, because every account needs its own bootstrap, role, alerts and sign-in profile, which is more upkeep than one person needs now.

### Shared account

- Good, because nothing new has to be created.
- Bad, because costs and permissions of unrelated projects mix.
