---
status: accepted
date: 2026-12-27
---

# Never access Scratch by automated means

## Context and problem statement

A certificate shows a child's Scratch project. US-05 planned to read each project's title and author from Scratch, to flag unshared projects and author mismatches. The [Scratch Terms of Service](https://mitscratch.freshdesk.com/en/support/solutions/articles/4000219182) dated 22 January 2026, read on 26 December 2026, forbid this twice:

- Section 11.6 forbids access through automated tools.
- Section 11.13 forbids automatic or programmatic extraction of any data.

They do not mention embedding.

## Considered options

- Look the project up from the server.
- Look the project up from the teacher's browser.
- The teacher opens the player and confirms by eye.

## Decision outcome

Chosen option: **confirmation by eye**, because it is the only option in which no program of ours asks Scratch for data.

- The teacher types the title, opens one player at a time and ticks that the project is shared and belongs to the student.
- A row with a link cannot be issued until it is ticked. Changing the link or the title clears the tick.
- Nothing loads from Scratch before the click. The app's CSP allows `frame-src https://scratch.mit.edu` and nothing else from Scratch.
- A test fails when code under `services/`, `apps/` or `tools/` requests `api.scratch.mit.edu` or fetches a `scratch.mit.edu` address.

A server lookup is rejected because it is both clauses at once. A lookup from the teacher's browser is rejected because a script in the browser is still an automated tool extracting data.

### Consequences

- Good, because the product does not depend on an interface it may not use.
- Bad, because titles are typed, so a title can be wrong.
- Bad, because an unshared project or another person's project is noticed only by the person who checks it.
