---
status: accepted
date: 2026-12-07
---

# Record AI assistance without making it an author

## Context and problem statement

Claude Code helps to write this repository. A reviewer needs to know that AI helped and who is responsible for the result. Tool defaults can name an AI as a co-author, which reads as shared authorship. We need one rule for commits and pull requests.

The Linux kernel guidance on [AI coding assistants](https://docs.kernel.org/process/coding-assistants.html), read on 2026-12-07, states that AI agents must not add `Signed-off-by` tags and that the human submitter reviews the code and takes full responsibility for it. The text we read does not define a trailer for AI assistance, so the trailer below is this project's own choice.

The Fedora [AI contribution policy](https://docs.fedoraproject.org/en-US/council/policy/ai-contribution-policy/) is a related reference. Its text could not be read on 2026-12-07, so this record relies on nothing from it.

## Considered options

- An `Assisted-by` trailer naming the tool only
- A `Co-Authored-By` trailer naming the AI model
- No record of AI assistance

## Decision outcome

Chosen option: **an `Assisted-by` trailer naming the tool only**, because it discloses the help without claiming that a tool is an author.

- The human is the author of every commit and signs it with their own key. An AI tool is never the author or a signer.
- A commit made with AI help carries `Assisted-by: Claude Code`. It names the agent only, not the model.
- A pull request states the help in its "AI assistance" line.
- `Co-Authored-By` is for people.
- Existing history is not rewritten.

### Consequences

- Good, because responsibility stays with one named person.
- Good, because `.claude/settings.json` adds the trailer, so it does not depend on memory.
- Bad, because the history does not show which model helped.
- Neutral, because commits made before this record keep their original trailers.

## Pros and cons of the options

### `Assisted-by` naming the tool only

- Good, because the help is disclosed and can be searched with `git log`.
- Good, because the trailer stays correct when the model changes.
- Bad, because GitHub gives it no special display; it shows only as message text.

### `Co-Authored-By` naming the AI model

- Good, because common tools add it by default.
- Bad, because it presents a tool as an author, and a tool cannot take responsibility.

### No record of AI assistance

- Good, because commit messages are shorter.
- Bad, because reviewers cannot tell how the change was produced.
