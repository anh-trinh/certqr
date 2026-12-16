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

## Amendment (15 December 2026): zip package, not a container image

The render function ships as a zip on x86_64, built by `NodejsFunction` with `@sparticuz/chromium` 158.0.1 and `puppeteer-core` 26.0.0 installed as packages. The two versions move together.

- No ECR repository, image build or image scanning is needed, and the function fits the zip size limit.
- x86_64 because the npm package of `@sparticuz/chromium` ships x64 binaries only.
- The launch arguments of `@sparticuz/chromium` that turn off web security and allow mixed content are removed.
- Chromium is also given a proxy that does not exist. The SSRF tests showed that it opens a TCP connection for a frame, an object or a meta refresh before request interception can refuse it.

- The renderer stops after 20 seconds and prints at most 2 pages (T14).
- The VPC has an S3 gateway endpoint only. The DynamoDB endpoint and the function's grant on job items come with the card whose code calls DynamoDB.
- The render function may write only under `renders/` and `previews/` in the files bucket, in its role and in the endpoint policy. Files under both expire after a day. `previews/` holds the exact preview of a template (M2.4), which the API reads back through a link signed for five minutes. A file that must last is copied to a key of its own, which the issuing card records.
- The files bucket is versioned, so expiry takes two lifecycle steps: a delete marker a day after the render, then the old version a day after that. S3 runs lifecycle once a day, so a render, which carries a child's name, can live up to about three days. This is longer than the 24 hours of US-10 for a deleted class; it is a residual risk for the operator to accept, and the erasure job must delete the versions explicitly if the target is to hold (see the erasure set in the data model).
- The browser is closed and started again after any failed render, and a launch that takes over 15 seconds fails.

Measured on dev on 16 December 2026 with `services/render/scripts/measure-render.mjs`, a PNG of `library/pixel.html` on the function above (x86_64, 2048 MB): cold p50 4602 ms and p95 5846 ms over 10 runs; warm p50 804 ms and p95 823 ms over 20 runs. Warm p95 is under the 5 second gate. A cold start costs about 4 seconds more than a warm render, so the caller must allow for it. A PDF was not measured.

Residual risks: Chromium runs without its own sandbox on Lambda, so the isolated subnets and the narrow IAM role are the containment. DNS queries still go to the VPC resolver.

Cold and warm render times are measured after the dev deploy with `node services/render/scripts/measure-render.mjs`.
