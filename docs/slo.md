# Service level objectives

Targets come from the non-functional requirements in [requirements.md](requirements.md). The window is 30 days. Targets that the requirements do not state are marked as estimates.

| SLI                                             | SLO                | Measured by                  |
| ----------------------------------------------- | ------------------ | ---------------------------- |
| Public page probes that succeed                 | 99.9%              | Lambda probe every 5 minutes |
| Authoring API probes that succeed               | 99.5%              | Lambda probe every 5 minutes |
| QR landing page time to first byte              | p95 500 ms or less | CloudFront logs, k6          |
| API read latency, warm                          | p95 300 ms or less | API Gateway metrics          |
| API write latency, warm                         | p95 800 ms or less | API Gateway metrics          |
| One certificate rendered, warm                  | p95 5 s or less    | job timestamps               |
| Batches of 30 finished within 2 minutes         | 95% (estimate)     | job timestamps               |
| Revocations visible within 10 minutes (US-09)   | 100%               | end-to-end test, status file |
| Class erasures finished within 24 hours (US-10) | 100%               | erasure job timestamps       |

## Error budget

| Objective     | Budget per 30 days | Failed probes allowed (of 8,640) |
| ------------- | ------------------ | -------------------------------- |
| Public pages  | 43.2 minutes       | 8                                |
| Authoring API | 216 minutes        | 43                               |

## Error budget policy

- Under 50% of a budget used: release as usual.
- 50% to 100% used: each release states how it is rolled back.
- Budget spent: only reliability and security changes are released until the 30-day window recovers.

## Postmortem triggers

Write a blameless postmortem when any of these happens:

- one incident uses more than 20% of a budget (estimate);
- a revocation or erasure misses its deadline;
- personal data is exposed, or one workspace reads another's data;
- a message reaches the dead-letter queue because of a code defect;
- data has to be restored from backup;
- a budget alert at 10 USD fires.

## DORA metrics

Filled from M1 onwards.

| Milestone | Deployment frequency | Lead time for changes | Change fail rate | Failed deployment recovery time |
| --------- | -------------------- | --------------------- | ---------------- | ------------------------------- |
| M1        |                      |                       |                  |                                 |
| M2        |                      |                       |                  |                                 |
| M3        |                      |                       |                  |                                 |
| M4        |                      |                       |                  |                                 |
