# Cost model

The estimate is about 3.06 USD a month at demo scale and 4.28 USD at 100 active users, under the 10 USD ceiling.

## Sources

Sydney (ap-southeast-2) prices were read on 7 December 2026 from the [AWS Price List bulk API](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/index.json), not from the AWS Pricing Calculator. US East figures and free allowances come from the project analysis of 6 December 2026, which read the official pricing pages. All usage volumes are estimates until Phase 5 measures them.

| Service            | Sydney price (USD)                                                             |
| ------------------ | ------------------------------------------------------------------------------ |
| Lambda             | 0.20 per million requests; 0.0000166667 per GB-second (x86)                    |
| API Gateway HTTP   | 1.29 per million requests                                                      |
| DynamoDB on demand | 0.71 per million writes; 0.1425 per million reads; PITR 0.228 per GB-month     |
| S3 Standard        | 0.025 per GB-month; 0.0055 per 1,000 PUT; 0.00044 per 1,000 GET                |
| CloudWatch         | Logs 0.67 per GB ingested, 0.033 per GB-month; 0.30 per metric; 0.10 per alarm |
| ECR                | 0.10 per GB-month                                                              |

## Scenarios (estimates)

| Input per month        | Demo          | 100 active users |
| ---------------------- | ------------- | ---------------- |
| Workspaces             | 2             | 50               |
| Certificates stored    | 200           | 20,000           |
| Certificates issued    | 100           | 2,000            |
| Scans                  | 2,000         | 100,000          |
| API requests           | 10,000        | 60,000           |
| DynamoDB writes, reads | 5,000, 20,000 | 50,000, 200,000  |
| DynamoDB size          | 0.01 GB       | 0.1 GB           |
| S3 size                | 0.2 GB        | 20 GB            |
| Logs ingested          | 0.05 GB       | 0.7 GB           |
| ECR size (3 images)    | 1 GB          | 1 GB             |

## Monthly cost, USD

| Service               | Sydney, demo | Sydney, 100 users | US East, 100 users | Note                                        |
| --------------------- | ------------ | ----------------- | ------------------ | ------------------------------------------- |
| Lambda                | 0            | 0                 | 0                  | about 16,000 GB-s, within 400,000 free      |
| API Gateway HTTP API  | 0.01         | 0.08              | 0.06               | free tier ignored                           |
| DynamoDB              | 0.01         | 0.09              | 0.06               | storage within 25 GB free                   |
| S3                    | 0.01         | 0.59              | 0.55               |                                             |
| CloudFront            | 0            | 0                 | 0                  | within 1 TB and 10M requests free           |
| KMS                   | 1.00         | 1.03              | 1.03               | US East price, not re-read for Sydney       |
| Cognito               | 0            | 0                 | 0                  | within 10,000 MAU free                      |
| Secrets Manager       | 0.40         | 0.40              | 0.40               | one Google secret, price not re-read        |
| SQS                   | 0            | 0                 | 0                  | free allowance, amount not checked          |
| CloudWatch            | 0.03         | 0.49              | 0.50               | assumes at most 10 metrics and alarms, free |
| ECR                   | 0.10         | 0.10              | 0.05               |                                             |
| Route 53 hosted zone  | 0.50         | 0.50              | 0.50               | global price                                |
| Domain (.com)         | 1.00         | 1.00              | 1.00               | about 12 a year                             |
| VPC gateway endpoints | 0            | 0                 | 0                  | no charge                                   |
| **Total**             | **3.06**     | **4.28**          | **4.15**           |                                             |

Without the Lambda free allowance, the 100-user total rises by about 0.27 USD.

## Cost per certificate

At 100 active users, the variable cost (total less KMS key, hosted zone, domain and secret, about 2.90) is about 1.38 USD for 2,000 certificates, or 0.0007 USD each. Render compute alone is 3 GB-seconds, or 0.00005 USD at the Sydney list price. Both are under the 0.002 USD target.

## Guardrails

- AWS Budgets with actual and forecast alerts at 5 and 10 USD.
- Cost Anomaly Detection.
- Default tags `project`, `environment` and `owner`, activated as cost allocation tags.
- 30-day retention on every log group.
- S3 lifecycle rules and an ECR lifecycle policy.

## Resources not to create

They bill while idle: NAT gateway, interface VPC endpoints, Application Load Balancer, RDS or Aurora, ECS or Fargate tasks, CloudWatch Synthetics canaries, Secrets Manager secrets (use SSM Parameter Store standard parameters), provisioned concurrency, a WAF web ACL until abuse appears, CloudFront SaaS Manager tenants, and more than one KMS key per environment.

One exception: a single Secrets Manager secret per environment holds the Google OAuth client secret. CloudFormation cannot pass an SSM `SecureString` to a Cognito identity provider, and the alternative, a custom resource with its own IAM permissions, is more code to secure than the 0.40 USD a month it saves.
