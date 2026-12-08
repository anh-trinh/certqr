---
status: accepted
date: 2026-12-07
---

# Store data in DynamoDB on demand, single table

## Context and problem statement

CertQR needs a choice for this layer: database.

## Decision drivers

Weights from the non-functional requirements: fit 25%, security 20%, cost 15%, maintainability 15%, AI tool handling 10%, performance and limits 10%, adoption and hiring 5%. Scores are 1 to 5 and higher is better (for cost, cheaper is better).

## Considered options

| Option                                                 | Fit | Sec | Cost | Maint | AI  | Perf | Adopt | Weighted |
| ------------------------------------------------------ | --- | --- | ---- | ----- | --- | ---- | ----- | -------- |
| **DynamoDB on demand, single table**                   | 4   | 5   | 5    | 4     | 4   | 5    | 4     | **4.45** |
| Aurora Serverless v2 PostgreSQL scaling to 0 ACU       | 4   | 4   | 2    | 4     | 5   | 2    | 5     | 3.65     |
| Managed Postgres from a third party (for example Neon) | 3   | 3   | 4    | 4     | 4   | 3    | 3     | 3.40     |

Evidence: DynamoDB on demand costs 0.625 USD per million writes and 0.125 USD per million reads, with 25 GB of storage always free (US East example prices). The access patterns are known and small: by workspace, by class, by certificate, by invite. Aurora can pause at 0 ACU, but resuming can take up to 15 seconds, which breaks the API p95, and a Lambda in a VPC then needs paid endpoints to reach other services. A third-party database would hold children's data outside the AWS account, and its Sydney region is not verified.

## Decision outcome

Chosen option: **DynamoDB on demand, single table**, because it has the highest weighted score.

### Consequences

- Good, because there is no database to resume and no VPC endpoint cost for the API.
- Bad, because the single table is designed around known access patterns.
