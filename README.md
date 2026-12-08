# CertQR

QR-verified certificates for kids' coding classes. The QR code opens the child's Scratch game with a verification strip.

Status: in development.

## Architecture at a glance

```mermaid
flowchart TB
  subgraph edge["CloudFront (global)"]
    cf["Distribution\n/app, /c/*, /api/*"]
  end
  subgraph syd["AWS ap-southeast-2"]
    spa["Authoring SPA\nReact, Vite (S3 bucket: app)"]
    pages["Public certificate pages\nstatic HTML, cert JSON, status JSON\n(S3 bucket: public)"]
    apigw["HTTP API\nJWT authorizer"]
    api["API function\nLambda, Node 24"]
    cognito["Cognito user pool\nGoogle federation"]
    ddb[("DynamoDB\nsingle table")]
    kms["KMS key\nECC_NIST_P256"]
    sqs["Render queue\nSQS and DLQ"]
    subgraph vpc["VPC, private subnets, no NAT"]
      render["Render worker\nLambda container, Chromium"]
    end
    files["Issued files\nS3 bucket: files\nversioning, lifecycle"]
    audit["Audit ledger\nS3 bucket: audit\nObject Lock, hashes only"]
    tpl["Templates and assets\nS3 bucket: templates"]
  end
  scratch["Scratch API"]
  cf --> spa
  cf --> pages
  cf --> apigw
  apigw -- "validates tokens from" --> cognito
  apigw --> api
  api --> ddb
  api -- "Sign" --> kms
  api -- "writes page, cert JSON, status" --> pages
  api --> tpl
  api -- "appends events" --> audit
  api -- "enqueues job" --> sqs
  api -- "GET project" --> scratch
  sqs --> render
  render -- "gateway endpoint" --> files
  render -- "gateway endpoint" --> tpl
  render -- "gateway endpoint: job status" --> ddb
```

More views in [docs/architecture.md](docs/architecture.md).

## Key decisions

- [GitHub OIDC deploys](docs/decisions/0005-github-oidc-deploys.md): no long-lived AWS keys in CI.
- [One account, two stages](docs/decisions/0006-one-account-two-stages.md): low cost and effort for one operator.
- [AWS serverless](docs/decisions/0007-aws-serverless-hosting.md): idle cost near zero, data stays in Sydney.
- [TypeScript on Node.js 24](docs/decisions/0002-toolchain.md): one language and one check command.
- [React and Vite SPA](docs/decisions/0008-react-vite-spa.md): no server rendering behind sign-in.
- [HTTP API](docs/decisions/0009-http-api.md): tokens validated before Lambda runs.
- [DynamoDB](docs/decisions/0010-dynamodb.md): small known access patterns, no resume delay.
- [Cognito](docs/decisions/0011-cognito.md): free at this scale, data in Sydney.
- [Chromium on Lambda](docs/decisions/0012-chromium-on-lambda.md): renders arbitrary template CSS.
- [AWS CDK](docs/decisions/0013-aws-cdk.md): same language as the app.
- [KMS signing](docs/decisions/0014-kms-signing.md): the private key never leaves KMS.
- [Scope of v0.1](docs/decisions/0015-scope-of-v0-1.md): kids mode only, fewer trust boundaries.

## Licence

Released under the [MIT Licence](LICENSE).
