---
status: accepted
date: 2026-12-06
---

# Record architecture decisions with MADR

## Context and problem statement

CertQR will make decisions about hosting, data and security that a reviewer later needs to understand. Without a record, the reasons are lost and the same questions are argued again. We need one lightweight format for recording decisions.

## Considered options

- MADR 4.0.0 (Markdown Architectural Decision Records)
- Nygard's original ADR template
- No decision records

## Decision outcome

Chosen option: **MADR 4.0.0**, because its fixed sections (context, options, outcome, consequences) make each decision quick to review and show which alternatives were rejected.

### Consequences

- Good, because every decision states its reason and its rejected options.
- Good, because the files are plain Markdown in `docs/decisions/`, reviewed in the same pull request as the change.
- Bad, because each significant decision costs a short write-up.
- Neutral, because accepted records are not edited. A later change adds a new record that supersedes the old one.

## Pros and cons of the options

### MADR 4.0.0

- Good, because the sections are explicit and consistent.
- Good, because options and their trade-offs are recorded.
- Bad, because it is longer than Nygard's template.

### Nygard template

- Good, because it is short.
- Bad, because it has no section for rejected options, so that reasoning is easy to skip.

### No decision records

- Good, because it costs nothing now.
- Bad, because reasons are lost and decisions are repeated or reversed by accident.
