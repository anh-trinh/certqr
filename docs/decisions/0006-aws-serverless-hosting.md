---
status: accepted
date: 2026-12-07
---

# Host on AWS serverless in ap-southeast-2

## Context and problem statement

CertQR needs a choice for this layer: compute and hosting platform.

## Decision drivers

Weights from the non-functional requirements: fit 25%, security 20%, cost 15%, maintainability 15%, AI tool handling 10%, performance and limits 10%, adoption and hiring 5%. Scores are 1 to 5 and higher is better (for cost, cheaper is better).

## Considered options

| Option                                                                     | Fit | Sec | Cost | Maint | AI  | Perf | Adopt | Weighted |
| -------------------------------------------------------------------------- | --- | --- | ---- | ----- | --- | ---- | ----- | -------- |
| **AWS serverless in ap-southeast-2** (Lambda, API Gateway, S3, CloudFront) | 5   | 5   | 5    | 4     | 5   | 4    | 5     | **4.75** |
| Cloudflare Workers, R2, D1                                                 | 3   | 4   | 5    | 4     | 4   | 5    | 3     | 3.95     |
| Containers (ECS Fargate or App Runner) with RDS                            | 4   | 4   | 1    | 3     | 4   | 4    | 4     | 3.40     |

Evidence: Lambda, DynamoDB and CloudFront keep always-free monthly allowances on both the Free and Paid account plans (Lambda: 1 million requests and 400,000 GB-seconds). Cloudflare R2 location hints are best effort, not a guarantee, and its jurisdictions cover the EU, FedRAMP and (since August 2026) the US, but not Australia, which fails the data-region default. Containers and RDS bill by the hour without traffic, which the playbook's idle cost rule rejects without an ADR.

## Decision outcome

Chosen option: **AWS serverless in ap-southeast-2 (Lambda, API Gateway, S3, CloudFront)**, because it has the highest weighted score.

### Consequences

- Good, because Lambda, DynamoDB and CloudFront keep always-free monthly allowances.
- Good, because stored data stays in ap-southeast-2.
