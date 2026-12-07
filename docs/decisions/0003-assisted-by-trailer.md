---
status: accepted
date: 2026-12-07
---

# Mark AI assistance with an Assisted-by trailer

## Context and problem statement

The author of each commit is accountable for every change in this repository. Claude Code drafts changes from task cards, and a reviewer needs to know that AI helped without losing sight of who is responsible. Claude Code adds `Co-Authored-By: <model> <noreply@anthropic.com>` to commits by default, which reads as shared authorship. We need one rule for commits and pull requests.

Claude Code's [settings](https://code.claude.com/docs/en/settings.md), checked on 2026-12-07, let `attribution.commit` replace the default trailer; an empty `attribution.pr` removes the pull request line, and `sessionUrl: false` removes the session link. The older `includeCoAuthoredBy` setting is deprecated.

The Linux kernel document on [AI coding assistants](https://docs.kernel.org/process/coding-assistants.html) (Documentation/process/coding-assistants.rst), checked on 2026-12-07, asks for `Assisted-by: AGENT_NAME:MODEL_VERSION [TOOL1] [TOOL2]` and says that AI agents must not add `Signed-off-by`. A kernel patch from July 2026 proposed simplifying the tag so that it names no model. This record cites only the kernel document; other project policies were not checked.

## Considered options

- Claude Code's default `Co-Authored-By` trailer
- No disclosure of AI assistance
- An `Assisted-by: Claude Code` trailer

## Decision outcome

Chosen option: **an `Assisted-by: Claude Code` trailer**, because it discloses the help without presenting a tool as an author.

- `.claude/settings.json` sets `"attribution": { "commit": "Assisted-by: Claude Code", "pr": "", "sessionUrl": false }`, so every commit Claude Code makes carries the trailer.
- The trailer names the agent, not the model: one committed setting cannot name the model each task uses, and the model is recorded per task in the build notes.
- A pull request states the help in its final "AI assistance:" line.
- An AI tool is never named in `Co-Authored-By`, `Signed-off-by` or the author field.

### Consequences

- Good, because responsibility stays with one named person.
- Good, because the setting adds the trailer, so it does not depend on memory.
- Good, because assisted commits can be counted with `git log --grep="^Assisted-by:"`.
- Bad, because the history does not show which model helped.
- Neutral, because `Co-Authored-By` stays for real people.
- Neutral, because commits made before this record keep their trailers, since rewriting history needs a force push.

## Pros and cons of the options

### Claude Code's default `Co-Authored-By` trailer

- Good, because it needs no setting.
- Bad, because GitHub shows and counts the tool as a co-author, which overstates its role and blurs responsibility.

### No disclosure of AI assistance

- Good, because commit messages are shorter.
- Bad, because it hides how the work was done.

### An `Assisted-by: Claude Code` trailer

- Good, because the help is disclosed and can be searched with `git log`.
- Good, because the trailer stays correct when the model changes.
- Bad, because it does not follow the kernel's `AGENT_NAME:MODEL_VERSION` form exactly.
