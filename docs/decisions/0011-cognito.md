---
status: accepted
date: 2026-12-07
---

# Authenticate with Amazon Cognito and Google federation

## Context and problem statement

CertQR needs a choice for this layer: authentication.

## Decision drivers

Weights from the non-functional requirements: fit 25%, security 20%, cost 15%, maintainability 15%, AI tool handling 10%, performance and limits 10%, adoption and hiring 5%. Scores are 1 to 5 and higher is better (for cost, cheaper is better).

## Considered options

| Option                                                        | Fit | Sec | Cost | Maint | AI  | Perf | Adopt | Weighted |
| ------------------------------------------------------------- | --- | --- | ---- | ----- | --- | ---- | ----- | -------- |
| **Amazon Cognito user pool in Sydney with Google federation** | 5   | 4   | 5    | 3     | 4   | 4    | 4     | **4.25** |
| Auth0                                                         | 3   | 5   | 3    | 5     | 4   | 4    | 4     | 3.95     |
| Clerk                                                         | 3   | 4   | 4    | 5     | 5   | 4    | 3     | 3.95     |

Evidence: Cognito Lite and Essentials include 10,000 monthly active users free without expiry (from the idea file's source, read on 6 December 2026). Its tokens plug straight into the HTTP API JWT authorizer. Auth0 and Clerk have better developer experience, but their Australian data residency on a free plan is not verified, and each adds a vendor that sees staff email addresses. The margin is small, so the ADR records it.

## Decision outcome

Chosen option: **Amazon Cognito user pool in Sydney with Google federation**, because it has the highest weighted score.

### Consequences

- Good, because its tokens plug straight into the HTTP API JWT authorizer.
- Bad, because Auth0 and Clerk have better developer experience, and the margin in score is small.
