---
paths: ["infra/**"]
---

- CDK in TypeScript. Every log group sets retention; every bucket blocks public access and enforces TLS.
- Default tags project, environment and owner come from the app; do not set them per resource.
- No NAT gateway, interface endpoint, load balancer or provisioned capacity without an ADR.
- Every stack change has a CDK assertion test. Never run cdk deploy; the operator or CI does.
