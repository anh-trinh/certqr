---
status: accepted
date: 2026-12-07
---

# Sign certificates with an AWS KMS ECDSA P-256 key

## Context and problem statement

CertQR needs a choice for this layer: signing.

## Decision drivers

Weights from the non-functional requirements: fit 25%, security 20%, cost 15%, maintainability 15%, AI tool handling 10%, performance and limits 10%, adoption and hiring 5%. Scores are 1 to 5 and higher is better (for cost, cheaper is better).

## Considered options

| Option                                                           | Fit | Sec | Cost | Maint | AI  | Perf | Adopt | Weighted |
| ---------------------------------------------------------------- | --- | --- | ---- | ----- | --- | ---- | ----- | -------- |
| **AWS KMS asymmetric key, ECC\_NIST\_P256 (ECDSA with SHA-256)** | 5   | 5   | 4    | 5     | 4   | 4    | 4     | **4.60** |
| Ed25519 key held by the application in SSM Parameter Store       | 4   | 2   | 5    | 4     | 4   | 5    | 3     | 3.80     |

Evidence: the private key never leaves KMS, so a leaked Lambda environment cannot forge certificates. Browsers verify ECDSA P-256 with the Web Crypto API, so the public page needs no library. Cost is 1 USD a month for the key and 0.15 USD per 10,000 signatures, with no free tier for Sign (idea file source, read on 6 December 2026).

## Decision outcome

Chosen option: **AWS KMS asymmetric key, ECC\_NIST\_P256 (ECDSA with SHA-256)**, because it has the highest weighted score.

### Consequences

- Good, because the public page verifies with the Web Crypto API and needs no library.
- Bad, because the key costs 1 USD a month and Sign has no free tier (0.15 USD per 10,000 signatures).
