---
status: accepted
date: 2026-12-07
---

# Limit v0.1 to kids mode

## Context and problem statement

The first release must be small enough to finish and safe enough to hold children's data.

## Considered options

- Kids mode only
- Kids mode and the roadmap features together

## Decision outcome

Chosen option: **kids mode only**, a certificate tool for Scratch classes, as scoped in [requirements](../requirements.md).

| Deferred               | Reason                                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Adult mode             | Adds a trust boundary (recipient sign-in) that the first release does not need.                                                                  |
| PAdES signatures       | Adds a trust boundary. No maintained Node library with a KMS signer was found, so it needs a spike; v0.1 relies on the KMS signature and the QR. |
| Custom domains         | Adds a trust boundary that the first release does not need.                                                                                      |
| Redirect QR mode       | Roadmap item, together with domain verification and Web Risk checks, which v0.1 does not include.                                                |
| Verifiable Credentials | Adds a trust boundary that the first release does not need.                                                                                      |

### Consequences

- Good, because the first release has fewer trust boundaries to secure.
- Bad, because adults, organisation domains and credential export wait for later releases.
