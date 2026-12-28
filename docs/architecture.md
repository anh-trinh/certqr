# Architecture

The system has two halves that share one signed record: an authoring app behind sign-in, and public certificate pages that are static files, so a QR scan never touches Lambda or the database. Signing happens once, at issue time, in the API function; the browser checks the signature on every scan.

## System context (C4 level 1)

```mermaid
flowchart LR
  staff(["Staff: owner, editor, issuer"])
  parent(["Parent or other viewer"])
  certqr["CertQR\nissues and verifies certificates"]
  google["Google identity\n(OIDC)"]
  scratch["Scratch\nproject API and embed"]
  ai["External AI tool\n(chosen by the staff member)"]
  staff -- "signs in, designs templates, issues" --> certqr
  parent -- "scans QR, views page" --> certqr
  certqr -- "federated sign-in" --> google
  certqr -- "reads project title and author" --> scratch
  parent -- "plays the embedded game" --> scratch
  staff -- "pastes the generated prompt" --> ai
```

## Containers (C4 level 2)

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
      render["Render worker\nLambda zip, Chromium"]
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

## Dynamic view: issue a class (US-06)

1. The issuer submits the class. The API function checks the role, the consent flag and every row again on the server.
2. For each row it creates a 16-byte random ID, builds canonical JSON (ID, template version and hash, field values, issue date, issuer workspace, origin of the public site), and signs its SHA-256 digest with KMS.
3. It writes the cert JSON, the signature and the static landing page to the public bucket, and a status file with a 5-minute cache lifetime, which meets the 10-minute revocation target in US-09.
4. It puts one render job per certificate on the SQS queue and returns a job ID. The SPA polls the job status.
5. The render worker loads the template version from S3, fills the escaped values and the QR image, renders the PNG and the page for the class PDF with JavaScript disabled and every non-`data:` request aborted, and writes the files to the files bucket.
6. After three failed attempts a job moves to the dead-letter queue, which raises an alarm with a runbook. The task itself may still say `pending`, so progress reports it as failed 15 minutes after the job was queued. The queue drives at most five renders; the render function reserves two more for template previews.

## Deployment view

One AWS account holds two CDK stages, `dev` and `prod`, separated by name prefixes and IAM conditions ([ADR 0006](decisions/0006-one-account-two-stages.md)). CloudFront is global and serves the SPA, the public pages and the API under one domain, so the app needs no CORS for the API. Everything else runs in ap-southeast-2.

```mermaid
flowchart TB
  subgraph account["One AWS account"]
    subgraph global["Global"]
      cfdev["CloudFront: dev"]
      cfprod["CloudFront: prod"]
    end
    subgraph syd["ap-southeast-2"]
      dev["dev stage"]
      prod["prod stage"]
    end
  end
  cfdev --> dev
  cfprod --> prod
```

## Data model summary

First cut: one DynamoDB table with keys `PK`/`SK` and one global secondary index. Items: `WS#<id>` workspace, `WS#<id>#MEMBER#<sub>` membership and role, `INVITE#<token-hash>`, `WS#<id>#TPL#<id>#V#<n>` template version, `WS#<id>#CLASS#<id>`, `CLASS#<id>#CERT#<id>`, `CERT#<id>` lookup, `JOB#<id>`. Personal data lives only on class and certificate items, so US-10 erases a known set of keys.

## Decisions

- [GitHub OIDC deploys](decisions/0005-github-oidc-deploys.md): no long-lived AWS keys in CI.
- [One account, two stages](decisions/0006-one-account-two-stages.md): low cost and effort for one operator.
- [AWS serverless](decisions/0007-aws-serverless-hosting.md): idle cost near zero, data stays in Sydney.
- [TypeScript on Node.js 24](decisions/0002-toolchain.md): one language and one check command.
- [React and Vite SPA](decisions/0008-react-vite-spa.md): no server rendering behind sign-in.
- [HTTP API](decisions/0009-http-api.md): tokens validated before Lambda runs.
- [DynamoDB](decisions/0010-dynamodb.md): small known access patterns, no resume delay.
- [Cognito](decisions/0011-cognito.md): free at this scale, data in Sydney.
- [Chromium on Lambda](decisions/0012-chromium-on-lambda.md): renders arbitrary template CSS.
- [AWS CDK](decisions/0013-aws-cdk.md): same language as the app.
- [KMS signing](decisions/0014-kms-signing.md): the private key never leaves KMS.
- [Scope of v0.1](decisions/0015-scope-of-v0-1.md): kids mode only, fewer trust boundaries.
