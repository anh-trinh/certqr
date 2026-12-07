# Data model

One DynamoDB table, `certqr-<environment>-main`, with keys `PK` and `SK` and one global secondary index, `GSI1` (`GSI1PK`, `GSI1SK`). See [ADR 0009](decisions/0009-dynamodb.md) and `infra/lib/data-stack.ts`.

## Item types

| Item               | PK                   | SK                | GSI1PK       | GSI1SK                      | Main attributes                                          |
| ------------------ | -------------------- | ----------------- | ------------ | --------------------------- | -------------------------------------------------------- |
| Workspace          | `WS#<ws>`            | `META`            |              |                             | name, createdAt                                          |
| Membership         | `WS#<ws>`            | `MEMBER#<sub>`    | `USER#<sub>` | `WS#<ws>`                   | role, email                                              |
| Invite             | `INVITE#<tokenHash>` | `META`            | `WS#<ws>`    | `INVITE#<expiresAt>#<hash>` | email, role, expiresAt (TTL)                             |
| Template version   | `WS#<ws>`            | `TPL#<tpl>#V#<n>` |              |                             | S3 key, content hash; `<n>` is zero padded               |
| Class              | `WS#<ws>`            | `CLASS#<class>`   |              |                             | class name, consent flag, who consented and when         |
| Certificate        | `CLASS#<class>`      | `CERT#<cert>`     |              |                             | student name, Scratch link and username, status, hash    |
| Certificate lookup | `CERT#<cert>`        | `META`            |              |                             | ws, class                                                |
| Issue job          | `JOB#<job>`          | `META`            |              |                             | ws, class, total, createdAt (TTL)                        |
| Idempotency key    | `WS#<ws>`            | `IDEM#<key>`      |              |                             | job ID, request hash, expiresAt (TTL)                    |
| Render task        | `JOB#<job>`          | `CERT#<cert>`     |              |                             | row number, state, attempts, startedAt, finishedAt (TTL) |

Library templates ship as files in the templates bucket and have no item.

## Access patterns

Every signed-in request first reads the membership item (`PK = WS#<ws>`, `SK = MEMBER#<sub>`). A missing item returns 404 (US-11).

| Story | Pattern                     | Key condition                                          | Index |
| ----- | --------------------------- | ------------------------------------------------------ | ----- |
| US-01 | List my workspaces          | `GSI1PK = USER#<sub>`                                  | GSI1  |
| US-02 | Create workspace and owner  | transaction: put `META` and `MEMBER#<sub>`             | table |
| US-02 | List members                | `PK = WS#<ws>`, `begins_with(SK, MEMBER#)`             | table |
| US-02 | List pending invites        | `GSI1PK = WS#<ws>`, `begins_with(GSI1SK, INVITE#)`     | GSI1  |
| US-02 | Accept invite               | get `INVITE#<tokenHash>`, then transaction             | table |
| US-03 | List templates and versions | `PK = WS#<ws>`, `begins_with(SK, TPL#)`                | table |
| US-04 | Save an immutable version   | put with `attribute_not_exists(PK)`                    | table |
| US-05 | Check pasted rows           | no stored data; rows are checked and returned          | none  |
| US-06 | Create class                | put `CLASS#<class>`                                    | table |
| US-06 | Claim the idempotency key   | put `IDEM#<key>` with `attribute_not_exists(PK)`       | table |
| US-06 | Issue certificates          | batched transactions: certificate, lookup, render task | table |
| US-06 | Poll job                    | `PK = JOB#<job>`                                       | table |
| US-07 | Scan the QR code            | no database read; static files in S3                   | none  |
| US-08 | Check the signature         | no database read; the browser checks it                | none  |
| US-09 | Revoke by certificate ID    | get `CERT#<cert>`, then update `CLASS#<class>`         | table |
| US-10 | Delete a class              | `PK = CLASS#<class>`                                   | table |
| US-11 | Refuse another workspace    | membership read above, then compare the item's `ws`    | table |

No pattern needs a second index.

## Personal data

| Where                       | Attributes                                    | Whose |
| --------------------------- | --------------------------------------------- | ----- |
| Certificate item            | student name, Scratch link and username       | child |
| Class item                  | class name (may identify a child's group)     | child |
| Files bucket                | PNG and class PDF with the printed name       | child |
| Public bucket               | short display name ("Minh N."), Scratch embed | child |
| Membership and invite items | email                                         | staff |

The signed certificate JSON in the public bucket holds only the short display name, never the full name. Queue messages, job items, logs and the audit ledger hold IDs and hashes only.

## Erasure set for US-10

Deleting class `<class>` removes, within 24 hours:

1. Every `CLASS#<class>` / `CERT#*` item: delete name, Scratch link and username; keep ID, hash and status `removed`.
2. The class item `CLASS#<class>`.
3. Every PNG and the class PDF in the files bucket.
4. In the public bucket, the certificate JSON and signature; the landing page is replaced with "Removed" and the status file set to `removed`.
5. Noncurrent S3 versions, which a lifecycle rule expires after 1 day.

Lifecycle expiry runs once a day, so step 5 can finish later than 24 hours after the request. M3 must delete the noncurrent versions explicitly or measure that the rule is fast enough.

**Known limit:** point-in-time recovery keeps deleted items for up to 35 days. A restore must replay the erasures made after the restore point.
