---
status: accepted
date: 2026-12-07
---

# Front the API with API Gateway HTTP API

## Context and problem statement

CertQR needs a choice for this layer: aPI front door.

## Decision drivers

Weights from the non-functional requirements: fit 25%, security 20%, cost 15%, maintainability 15%, AI tool handling 10%, performance and limits 10%, adoption and hiring 5%. Scores are 1 to 5 and higher is better (for cost, cheaper is better).

## Considered options

| Option                                         | Fit | Sec | Cost | Maint | AI  | Perf | Adopt | Weighted |
| ---------------------------------------------- | --- | --- | ---- | ----- | --- | ---- | ----- | -------- |
| **API Gateway HTTP API with a JWT authorizer** | 5   | 5   | 4    | 5     | 5   | 4    | 5     | **4.75** |
| API Gateway REST API                           | 4   | 5   | 2    | 4     | 5   | 4    | 5     | 4.05     |
| Lambda function URL behind CloudFront OAC      | 3   | 4   | 5    | 3     | 3   | 5    | 3     | 3.70     |

Evidence: HTTP API costs 1.00 USD per million requests and REST API 3.50 USD (US example prices; Sydney not verified). The HTTP API free tier of 1 million calls lasts 12 months for new customers only. The built-in JWT authorizer validates Cognito tokens before Lambda runs, which removes hand-written token code (OWASP A07). A function URL behind OAC needs the client to send the SHA-256 of every POST or PUT body, because Lambda does not accept unsigned payloads, and authorisation moves into application code.

## Decision outcome

Chosen option: **API Gateway HTTP API with a JWT authorizer**, because it has the highest weighted score.

### Consequences

- Good, because the JWT authorizer validates Cognito tokens before Lambda runs.
- Bad, because the 1 million call free tier lasts 12 months, for new customers only.
