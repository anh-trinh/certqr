---
name: new-adr
description: Create the next numbered ADR file in MADR 4.0.0 format.
disable-model-invocation: true
arguments: [title]
argument-hint: <title in kebab-case>
---

List docs/decisions/, take the next four-digit number, and create docs/decisions/<number>-$title.md with the MADR 4.0.0 sections: Context and Problem Statement, Decision Drivers, Considered Options, Decision Outcome, Consequences, Confirmation, Pros and Cons of the Options. Leave the body for the task to fill.
