# Requirements

## 1. Problem, users and scope

### Problem

Teachers in coding classes for children give printed or PDF certificates that anyone can edit, and the certificate says nothing about what the child actually built. Existing certificate platforms (Certifier, Sertifier, Certopus) target adult training and charge for verification features, while none of them links a certificate to the child's Scratch project or keeps the child's identity private by default.

### Users

- **Owner:** runs a centre or a class. Creates the workspace, invites staff, owns templates.
- **Editor:** edits templates. **Issuer:** issues and revokes certificates only. **Viewer:** reads only.
- **Parent or viewer of a certificate:** scans the QR code, plays the child's game, checks that the certificate is genuine. Never signs in.
- **Student:** never signs in and never gives data directly. The teacher enters a display name and a Scratch link.

### Scope

The first release (v0.1) is a kids-mode certificate tool for Scratch classes, defined by the user stories in section 2.

### Out of scope for v0.1

Adult mode and recipient sign-in, custom domains for organisations, "redirect" QR mode and Web Risk checks, domain verification badge, PAdES signatures, Verifiable Credentials and Open Badges export, self-host export bundle, AI inside the app, payments, and a mobile app. These are roadmap issues.

## 2. User stories

Identifiers such as V8.2.1 refer to [OWASP ASVS 5.0.0](https://github.com/OWASP/ASVS/tree/v5.0.0/5.0/en). Only Level 1 and Level 2 requirements are listed, from chapters V1, V2, V5, V6, V7, V8, V14 and V16. Abuse cases sit under the stories they threaten.

### US-01

As an owner, I sign in with Google so that I do not manage another password.

Given a Google account with a verified email, when I choose "Sign in with Google", then I land on my workspaces page. Given an expired session, when I call the API, then I get 401 and the app returns me to sign-in.

ASVS: V6.8.1, V6.8.2, V6.8.4, V7.2.1, V7.2.4, V7.3.1, V7.3.2, V7.4.1, V16.3.1

### US-02

As an owner, I create a workspace and invite staff by email with a role.

Given an invite for a@x.test as Issuer, when b@x.test signs in and opens the invite link, then the invite is refused. Given a@x.test with `email_verified = true`, when they accept, then they can issue but cannot edit templates.

ASVS: V1.3.11, V2.3.1, V6.4.1, V8.2.1, V8.3.1, V8.4.1

**Abuse case, fake school workspace:** someone creates a workspace under the name of a real school or centre and issues certificates that appear to come from it. This also threatens US-07, which shows "Valid, issued by \<org>".

### US-03

As an editor, I pick a template from the library and preview it with the longest name in the class.

Given the library, when I choose a template, then a preview renders in a sandboxed frame within 5 seconds, with the longest student name fitted on one line.

ASVS: V1.3.5, V1.3.7, V2.2.1, V8.2.1

### US-04

As an editor, I paste my own HTML template and the checker fixes common problems.

Given HTML with a script tag, an external font and a missing QR field, when I save, then the script and link are removed, the font is replaced, and I am offered "Add QR bottom right". The saved version is immutable.

ASVS: V1.3.1, V1.3.4, V1.3.5, V1.3.6, V2.2.1, V2.2.2, V5.2.1

**Abuse case, oversized paste:** someone pastes a very large template to exhaust the checker or the render worker.

### US-05

As an issuer, I paste a class list from a spreadsheet.

Given rows of name, Scratch link and project title, when I paste, then each row keeps what I typed, and a row with a link cannot be issued until I have opened its player and confirmed that the project is shared and belongs to the student. Nothing is looked up from Scratch ([ADR 0021](decisions/0021-no-automated-access-to-scratch.md)).

ASVS: V1.2.2, V1.3.6, V2.2.1, V2.2.2, V2.2.3, V2.3.2, V14.2.3, V16.5.2

**Abuse case, oversized paste:** someone pastes thousands of rows to exhaust the API.

**Abuse case, foreign Scratch project:** a row links to a project that another person made, so the certificate credits the child with work that is not theirs.

### US-06

As an issuer, I issue certificates for the whole class with one action.

Given 25 valid rows and parent consent ticked, when I choose "Create 25 certificates", then within 2 minutes I can download one PDF for printing and 25 PNG files. Given consent not ticked, the action is disabled.

ASVS: V2.2.2, V2.3.1, V2.3.2, V2.3.3, V2.4.1, V5.3.2, V5.4.1, V8.2.1

### US-07

As a parent, I scan the QR code and see the child's game with a verification strip.

Given a valid certificate, when I scan, then I see "Valid, issued by \<org>", the child's display name as "Minh N.", the playable Scratch embed, and no full name anywhere in the page or its metadata.

ASVS: V1.2.1, V1.2.3, V14.2.1, V14.2.3, V14.2.4

**Abuse case, guessed certificate IDs:** someone enumerates certificate IDs to collect the names and projects of children.

### US-08

As a parent, I can trust the strip because the browser checks the signature.

Given a page whose certificate data was edited in S3, when it loads, then the strip shows "Cannot verify" in red. Given the original data, it shows "Valid".

ASVS: V16.5.3

### US-09

As an issuer, I revoke a certificate and issue a corrected one.

Given an issued certificate, when I revoke it, then within 10 minutes its page shows "Revoked on \<date>" and the new certificate has a new ID. No edit action exists.

ASVS: V2.3.1, V2.3.3, V8.2.1, V8.2.2, V14.2.2

### US-10

As an owner, I delete a class and its personal data is erased.

Given a class with 25 certificates, when I delete it, then within 24 hours names and Scratch usernames are erased from the database, files and pages, and each QR shows "Removed" with only the hash and status kept.

ASVS: V8.2.1, V14.1.2, V14.2.2, V14.2.4, V16.2.5

### US-11

As a staff member, I only see my own workspaces.

Given user A in workspace 1 and user B in workspace 2, when A requests any object of workspace 2 by ID, then the API returns 404 and logs an access-denied event.

ASVS: V8.2.2, V8.3.1, V8.4.1, V16.3.2

**Abuse case, guessed certificate IDs:** a signed-in user of one workspace requests certificates of another workspace by guessing their IDs.

## 3. Non-functional requirements

| Area                  | Requirement                                                                                                                                                                  | How it is measured                                                                                   |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Latency, public pages | p95 time to first byte 500 ms or less for the QR landing page                                                                                                                | CloudFront logs, k6 from Sydney and Ho Chi Minh City                                                 |
| Latency, API          | p95 300 ms or less for reads, 800 ms for writes (warm)                                                                                                                       | API Gateway metrics, `docs/performance.md`                                                           |
| Latency, rendering    | One certificate rendered in 5 s or less at p95 (warm); a batch of 30 completed in 2 minutes or less                                                                          | Job timestamps in DynamoDB                                                                           |
| Front end             | LCP 2.5 s, INP 200 ms, CLS 0.1 at p75; landing page JavaScript 50 KB or less gzipped                                                                                         | Lighthouse CI, web-vitals                                                                            |
| Availability          | Public pages 99.9% a month (static on S3 and CloudFront); authoring API 99.5%                                                                                                | Scheduled Lambda probe every 5 minutes (CloudWatch Synthetics would cost more than the whole system) |
| Cost ceiling          | 10 USD a month at demo scale; compute cost 0.002 USD or less per certificate issued                                                                                          | `docs/cost.md`, AWS Budgets at 5 and 10 USD                                                          |
| Security              | OWASP ASVS 5.0 Level 2, because the system stores children's personal data                                                                                                   | ASVS IDs in tests, `/security-review` on T2 cards                                                    |
| Accessibility         | WCAG 2.2 AA for the app and the public pages                                                                                                                                 | axe-core in Playwright, manual keyboard and screen reader pass per milestone                         |
| Data region           | All stored data in ap-southeast-2; public pages cached at the edge contain no full names                                                                                     | IaC review, test that scans published HTML for full names                                            |
| Privacy               | Collect only display name, class, and Scratch link; erase personal data of a deleted class within 24 hours                                                                   | US-10 tests                                                                                          |
| Recovery              | RPO 15 minutes for DynamoDB (point-in-time recovery), RPO 0 for issued files (S3 versioning; noncurrent versions expire after 1 day so erasure still completes); RTO 4 hours | Restore test recorded at each milestone                                                              |
| Link lifetime         | A QR link printed today keeps resolving for at least 5 years, or the organisation can host the export itself                                                                 | Roadmap: export bundle; ADR on domain ownership                                                      |

## 4. Open questions

Neither source below has been checked by the operator yet. Nothing in this document is legal advice.

### Australian Children's Online Privacy Code

**Status:** not checked. The [OAIC page](https://www.oaic.gov.au/privacy/privacy-registers/privacy-codes/childrens-online-privacy-code) is to be read again after 10 December 2026, the date by which the OAIC has to register the code. Record whether it is registered and when it starts to apply.

**If restrictive:** the parent consent step (US-06), the data collected (privacy requirement in section 3), what the public page shows (US-07) and erasure (US-10) may all need to change. The design keeps privacy settings high by default in the meantime.

### Scratch Terms of Service

**Status:** checked on 26 December 2026. The [Scratch Terms of Service](https://mitscratch.freshdesk.com/en/support/solutions/articles/4000219182) dated 22 January 2026 forbid automated access (11.6) and automatic extraction of data (11.13), and do not mention embedding.

**Effect:** titles are typed, and unshared projects and author mismatches are checked by a person ([ADR 0021](decisions/0021-no-automated-access-to-scratch.md)). The foreign Scratch project abuse case has no automated control. US-07 keeps the embed.
