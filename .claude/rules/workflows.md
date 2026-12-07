---
paths: [".github/workflows/**"]
---

- Top-level `permissions: contents: read`; grant more per job only.
- Pin every action to a full commit SHA with the version in a comment.
- Never interpolate untrusted event fields into `run:`; pass them through `env`.
- No `pull_request_target`. Job names are stable because rulesets require them.
