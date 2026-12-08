---
status: accepted
date: 2026-12-07
---

# Render with headless Chromium on Lambda

## Context and problem statement

CertQR needs a choice for this layer: rendering HTML to PDF and PNG.

## Decision drivers

Weights from the non-functional requirements: fit 25%, security 20%, cost 15%, maintainability 15%, AI tool handling 10%, performance and limits 10%, adoption and hiring 5%. Scores are 1 to 5 and higher is better (for cost, cheaper is better).

## Considered options

| Option                                                                                                                     | Fit | Sec | Cost | Maint | AI  | Perf | Adopt | Weighted |
| -------------------------------------------------------------------------------------------------------------------------- | --- | --- | ---- | ----- | --- | ---- | ----- | -------- |
| **Headless Chromium on Lambda** (`@sparticuz/chromium` with `puppeteer-core`, container image, VPC with no internet route) | 5   | 4   | 4    | 3     | 4   | 3    | 4     | **4.00** |
| Satori and resvg (JSX to SVG to PNG) with pdf-lib                                                                          | 2   | 5   | 5    | 4     | 3   | 5    | 3     | 3.80     |
| Gotenberg on ECS Fargate                                                                                                   | 5   | 4   | 1    | 4     | 3   | 4    | 3     | 3.65     |

Evidence: `@sparticuz/chromium` v149.0.0 was released on 27 May 2026, follows Chromium's release cycle rather than semantic versioning, and ships arm64 binaries only through the `-min` package or a layer. Templates come from AI tools and contain arbitrary CSS, which Satori's CSS subset cannot render (not verified in detail; Phase 2 spike). The SSRF risk of a browser renderer is handled by design: the render function runs in a VPC subnet with no NAT gateway and only free gateway endpoints for S3 and DynamoDB, so it has no route to the internet, and Puppeteer also blocks every request except `data:` URLs.

## Decision outcome

Chosen option: **Headless Chromium on Lambda (`@sparticuz/chromium` with `puppeteer-core`, container image, VPC with no internet route)**, because it has the highest weighted score.

### Consequences

- Good, because it renders the arbitrary CSS of AI-made templates.
- Bad, because the SSRF risk must be handled by design: no internet route, and every request except `data:` URLs blocked.
