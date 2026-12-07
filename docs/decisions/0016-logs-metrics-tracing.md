---
status: accepted
date: 2026-12-07
---

# Use Powertools for AWS Lambda for logs, metrics and tracing

## Context and problem statement

The SLOs need structured logs with a correlation ID, a few business metrics and a way to follow a slow API request. The system stores children's personal data, and the render worker runs in a VPC with no NAT gateway.

## Considered options

- Powertools for AWS Lambda (TypeScript): Logger, Metrics and Tracer.
- OpenTelemetry through the AWS Distro for OpenTelemetry (ADOT).
- Plain `console` JSON, with no tracing.

## Decision outcome

Chosen option: **Powertools**, because one library family covers all three signals with little code.

- Logger: `@aws-lambda-powertools/logger`, one instance per service, `injectLambdaContext` middleware. Never log the event or any name.
- Metrics: `@aws-lambda-powertools/metrics`, written to stdout in Embedded Metric Format, so no API call or endpoint is needed. At most 10 metrics.
- Tracer: `@aws-lambda-powertools/tracer`, API function only, with response and error capture turned off so that personal data does not enter traces. It wraps the AWS X-Ray SDK, not OpenTelemetry.

The render worker has no tracer: sending traces from its VPC would need a paid interface endpoint. Job timestamps measure it instead.

ADOT is rejected because the Powertools documentation gives lower cold start latency as the reason it uses the X-Ray SDK. Plain `console` is rejected because correlation IDs and metric format would be written by hand.

### Consequences

- Good, because logs and metrics work inside the VPC at no extra network cost.
- Bad, because the tracer ties traces to X-Ray. Before M1 adds it, check the support status of the X-Ray SDK; the Powertools tracer page shows no notice, and AWS's own SDK pages were not checked.
- Bad, because the X-Ray SDK is CommonJS, so an ESM bundle needs an esbuild `createRequire` banner.

## Sources

Powertools for AWS Lambda (TypeScript) documentation for [Logger](https://docs.aws.amazon.com/powertools/typescript/latest/features/logger/), [Metrics](https://docs.aws.amazon.com/powertools/typescript/latest/features/metrics/) and [Tracer](https://docs.aws.amazon.com/powertools/typescript/latest/features/tracer/), read on 7 December 2026.
