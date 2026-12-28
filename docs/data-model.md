# Data model

One DynamoDB table, `certqr-<environment>-main`, with keys `PK` and `SK` and one global secondary index, `GSI1` (`GSI1PK`, `GSI1SK`). See [ADR 0010](decisions/0010-dynamodb.md) and `infra/lib/data-stack.ts`.

## Item types

| Item               | PK                   | SK                | GSI1PK       | GSI1SK                      | Main attributes                                                                                                                                                        |
| ------------------ | -------------------- | ----------------- | ------------ | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace          | `WS#<ws>`            | `META`            |              |                             | name, createdAt                                                                                                                                                        |
| Membership         | `WS#<ws>`            | `MEMBER#<sub>`    | `USER#<sub>` | `WS#<ws>`                   | role, email                                                                                                                                                            |
| Owned count        | `USER#<sub>`         | `OWNED`           |              |                             | owned (number of workspaces the user created)                                                                                                                          |
| Invite             | `INVITE#<tokenHash>` | `META`            | `WS#<ws>`    | `INVITE#<expiresAt>#<hash>` | workspaceId, email, role, expiresAt (epoch seconds, TTL), usedAt, revokedAt                                                                                            |
| Template version   | `WS#<ws>`            | `TPL#<tpl>#V#<n>` |              |                             | S3 key, content hash, name, createdAt; `<n>` is zero padded to six digits                                                                                              |
| Class              | `WS#<ws>`            | `CLASS#<class>`   |              |                             | class name, teacher name, issue date, template ID and version, status (`active`, `deleting`), issue job ID, consent text version, who consented and when               |
| Certificate        | `CLASS#<class>`      | `CERT#<cert>`     |              |                             | given name, family name, Scratch link, project title, status (`pending`, `issued`, `revoked`, `removed`), consent text version, who consented and when, issuedAt, hash |
| Certificate lookup | `CERT#<cert>`        | `META`            |              |                             | ws, class                                                                                                                                                              |
| Issue job          | `JOB#<job>`          | `META`            |              |                             | ws, class, createdAt, queuedAt, pdfQueuedAt, pdfCertificates, pdfReadyAt, pdfBytes                                                                                     |
| Render task        | `JOB#<job>`          | `CERT#<cert>`     |              |                             | state (`pending`, `done`, `failed`), errorCode, finishedAt, bytes                                                                                                      |

An invite is pending while it has `GSI1PK`: accepting or revoking it removes both index keys. DynamoDB deletes it some time after `expiresAt`, so reads check the time as well.

Library templates ship as files in the templates bucket and have no item.

## Access patterns

Every signed-in request first reads the membership item (`PK = WS#<ws>`, `SK = MEMBER#<sub>`). A missing item returns 404 (US-11).

| Story | Pattern                     | Key condition                                                                                                  | Index |
| ----- | --------------------------- | -------------------------------------------------------------------------------------------------------------- | ----- |
| US-01 | List my workspaces          | `GSI1PK = USER#<sub>`                                                                                          | GSI1  |
| US-02 | Create workspace and owner  | transaction: put `META` and `MEMBER#<sub>`, add 1 to `OWNED` while it is below 5                               | table |
| US-02 | Read one workspace          | get `WS#<ws>` / `META`                                                                                         | table |
| US-02 | List members                | `PK = WS#<ws>`, `begins_with(SK, MEMBER#)`                                                                     | table |
| US-02 | List pending invites        | `GSI1PK = WS#<ws>`, `GSI1SK BETWEEN INVITE#<now+1> AND INVITE$` (unexpired only)                               | GSI1  |
| US-02 | Accept invite               | get `INVITE#<tokenHash>`, then transaction                                                                     | table |
| US-02 | Revoke invite               | update `INVITE#<tokenHash>` while it is pending and belongs to `<ws>`                                          | table |
| US-03 | List templates and versions | `PK = WS#<ws>`, `begins_with(SK, TPL#)`                                                                        | table |
| US-04 | Save an immutable version   | put with `attribute_not_exists(PK)`                                                                            | table |
| US-05 | Check pasted rows           | no stored data; rows are checked and returned                                                                  | none  |
| US-05 | Save, edit, remove students | put `CERT#<cert>` with status `pending`; update while pending; remove sets `removed` and erases names          | table |
| US-05 | List students               | `PK = CLASS#<class>`, `begins_with(SK, CERT#)`, `removed` left out                                             | table |
| US-06 | Create class                | put `CLASS#<class>`                                                                                            | table |
| US-06 | Issue certificates          | claim the job on `CLASS#<class>`, then one transaction per student: swap in `CERT#<cert>`, lookup, render task | table |
| US-06 | Poll job                    | `PK = JOB#<job>`; once, claim the class PDF on `META`                                                          | table |
| US-07 | Scan the QR code            | no database read; static files in S3                                                                           | none  |
| US-08 | Check the signature         | no database read; the browser checks it                                                                        | none  |
| US-09 | Revoke by certificate ID    | get `CERT#<cert>`, then update `CLASS#<class>`                                                                 | table |
| US-10 | Delete a class              | `PK = CLASS#<class>`                                                                                           | table |
| US-11 | Refuse another workspace    | membership read above, then the ownership check below                                                          | table |

**Ownership check:** membership of `<ws>` does not prove that an object belongs to `<ws>`. Every class route first gets `WS#<ws>` / `CLASS#<class>`; job and certificate routes compare the `ws` on the job or lookup item. A mismatch or a missing item returns 404.

**Issuing a class:** the first request writes a job ID and the consent on the class item, so a class has one job and a retry returns it. The class item keeps the first consent; each certificate records the consent of the request that added it. Each waiting student is moved in one transaction to a new `CERT#<cert>` key (16 random bytes in base32) carrying the job ID, with its lookup item and render task; the old item is deleted on the condition that the checked fields are unchanged. A student in a job can no longer be edited or removed. The certificate stays `pending` until the worker has stored its files. A retry queues every task that is not `done`, and the total is the number of task items. Each request sets `queuedAt`; 15 minutes after it, progress counts a task still `pending` as failed, because a render that times out records nothing.

No pattern needs a second index.

## Personal data

| Where                       | Attributes                                         | Whose |
| --------------------------- | -------------------------------------------------- | ----- |
| Certificate item            | given and family name, Scratch link, project title | child |
| Class item                  | class name (may identify a child's group)          | child |
| Class item                  | teacher name                                       | staff |
| Files bucket                | PNG, page PDF and class PDF with the printed name  | child |
| Public bucket               | short display name ("Minh N."), Scratch embed      | child |
| Membership and invite items | email                                              | staff |

The signed certificate JSON in the public bucket holds only the short display name, never the full name. Queue messages, job items, logs and the audit ledger hold IDs and hashes only.

## Retention of generated files

The files bucket deletes `certs/` (the PNG and one-page PDF of each certificate) and `classes/` (the class PDF) 30 days after they are written; the old version goes about a day later. A teacher who needs a file after that has none to download. The `certificates` and job items stay.

## Erasure set for US-10

Deleting class `<class>` removes, within 24 hours:

1. First, set the class item to `deleting`. Issuing for it is refused from then on.
2. Every `CLASS#<class>` / `CERT#*` item: delete both names, Scratch link and project title; keep ID, hash and status `removed`.
3. Every PNG, one-page PDF and the class PDF in the files bucket.
4. In the public bucket, the certificate JSON and signature; the landing page is replaced with "Removed" and the status file set to `removed`.
5. Noncurrent S3 versions, which a lifecycle rule expires after 1 day.
6. Last, the class item `WS#<ws>` / `CLASS#<class>`. Until then a failed erasure is retried from it.

Lifecycle expiry runs once a day, so step 5 can finish later than 24 hours after the request. M3 must delete the noncurrent versions explicitly or measure that the rule is fast enough.

**Known limit:** point-in-time recovery keeps deleted items for up to 35 days. A restore must replay the erasures made after the restore point.
