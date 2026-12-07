# Model routing

Checked on 6 December 2026 against the Claude Code docs: model configuration, prompt caching, skills, subagents (https://code.claude.com/docs/en/model-config.md, https://code.claude.com/docs/en/prompt-caching.md).

The operator chooses the model and effort for each task with `/model` and `/effort` before the prompt. The aliases resolve to Sonnet 5.5 (`sonnet`), Opus 5.5 (`opus`) and Haiku 5.5 (`haiku`) on the Claude plan. Effort levels are low, medium, high, xhigh and max; the default is medium.

| Work in this repository                                                                                           | Tier      | Model                                                                       | Effort | Reason                                                                         |
| ----------------------------------------------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------ |
| Docs, templates, labels, manual test guides                                                                       | T0        | sonnet (haiku when the prompt gives the content)                            | low    | The content is defined; speed matters more than depth                          |
| Feature slices, bug fixes, refactors, CI jobs without permission changes                                          | T1        | sonnet                                                                      | medium | Needs planning and tests, not deep security reasoning                          |
| Authentication, access control, secrets, IAM, OIDC, workflow permissions, rulesets, infrastructure, data deletion | T2        | sonnet                                                                      | high   | Mistakes here are security defects; high effort checks more cases              |
| Architecture spike, threat model, IAM or OIDC policy design, a bug Sonnet failed twice                            | Exception | opus                                                                        | medium | Used for one whole session, then back to sonnet                                |
| Review                                                                                                            | by tier   | `/code-review low` (T1), `/code-review medium` plus `/security-review` (T2) |        | Runs in a fresh session, so it never sees the conversation that wrote the code |

- `opusplan` is not the default: each plan mode toggle switches the model, and a model switch rebuilds the prompt cache.
- Switching model mid-session rebuilds the cache. Changing effort keeps the cache on Sonnet 5.5, Opus 5.5 and Haiku 5.5 with a Claude plan, but each task still sets effort once, so results are comparable.
- `ultrathink` in a prompt raises reasoning for that turn only.
- Escalate effort when Claude skips files, tests or checks. Start a new session on a stronger model when it fails with full context. Fix the prompt when context was missing.
- The subagents carry their own model: Explore and test-runner run on haiku.
- Cost evidence: the weekly usage per task is recorded during the build and summarised in docs/ai-workflow.md.
