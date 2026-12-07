---
status: accepted
date: 2026-12-07
---

# Build the authoring app as a React and Vite static SPA

## Context and problem statement

CertQR needs a choice for this layer: front end for the authoring app.

## Decision drivers

Weights from the non-functional requirements: fit 25%, security 20%, cost 15%, maintainability 15%, AI tool handling 10%, performance and limits 10%, adoption and hiring 5%. Scores are 1 to 5 and higher is better (for cost, cheaper is better).

## Considered options

| Option                                                    | Fit | Sec | Cost | Maint | AI  | Perf | Adopt | Weighted |
| --------------------------------------------------------- | --- | --- | ---- | ----- | --- | ---- | ----- | -------- |
| **React 19 with Vite 8, static SPA on S3 and CloudFront** | 5   | 4   | 5    | 4     | 5   | 4    | 5     | **4.55** |
| SvelteKit with the static adapter                         | 4   | 4   | 5    | 4     | 3   | 5    | 3     | 4.10     |
| Next.js with server rendering on Lambda                   | 3   | 3   | 3    | 4     | 5   | 5    | 5     | 3.65     |

Evidence: Vite 8 became stable on 12 March 2026 with Rolldown as its single bundler, and Vite 8.1 followed on 23 June 2026. The app sits behind sign-in and needs no search indexing, so server rendering only adds a second runtime and a server trust boundary. The public QR pages are not part of this app: they are plain HTML generated at issue time, with one small TypeScript verify script.

## Decision outcome

Chosen option: **React 19 with Vite 8, static SPA on S3 and CloudFront**, because it has the highest weighted score.

### Consequences

- Good, because there is no second runtime or server trust boundary.
- Neutral, because the public QR pages are not part of this app: they are plain HTML generated at issue time.
