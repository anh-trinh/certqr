---
status: accepted
date: 2026-12-07
---

# Define infrastructure with AWS CDK v2 in TypeScript

## Context and problem statement

CertQR needs a choice for this layer: infrastructure as code.

## Decision drivers

Weights from the non-functional requirements: fit 25%, security 20%, cost 15%, maintainability 15%, AI tool handling 10%, performance and limits 10%, adoption and hiring 5%. Scores are 1 to 5 and higher is better (for cost, cheaper is better).

## Considered options

| Option                       | Fit | Sec | Cost | Maint | AI  | Perf | Adopt | Weighted |
| ---------------------------- | --- | --- | ---- | ----- | --- | ---- | ----- | -------- |
| **AWS CDK v2 in TypeScript** | 5   | 4   | 5    | 4     | 4   | 4    | 4     | **4.40** |
| Terraform or OpenTofu        | 4   | 4   | 4    | 4     | 5   | 4    | 5     | 4.15     |
| AWS SAM                      | 3   | 4   | 5    | 3     | 4   | 4    | 3     | 3.70     |

Evidence: CDK uses the same language and has L2 constructs for every service in the design. CVE-2026-11417 (OS command injection in `NodejsFunction` local bundling) is fixed in `aws-cdk-lib` 2.245.0, and 2.246.0 on Windows, so Phase 0 pins a version at or above 2.246.0; socket.dev lists 2.269.0 as the latest. SAM covers Lambda and API Gateway well, but CloudFront, Cognito and KMS would need raw CloudFormation.

## Decision outcome

Chosen option: **AWS CDK v2 in TypeScript**, because it has the highest weighted score.

### Consequences

- Good, because the app and the infrastructure share one language.
- Neutral, because `aws-cdk-lib` is pinned at 2.246.0 or above (CVE-2026-11417).
