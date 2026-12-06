# Contributing

## Prerequisites

- Node.js 24
- pnpm 11
- Go, because pre-commit builds the gitleaks hook from source
- uv, which installs pre-commit (`uv tool install pre-commit`), so the secret scan runs before each commit

## Workflow

- **Branches:** `<type>/<issue>-<slug>`, for example `docs/2-health-files`. The issue number links the work to its reason.
- **Commits:** [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/) with a lowercase subject. The body explains why, not what.
- **Signing:** all commits are signed, so authorship can be verified.
- **Pull requests:** one PR per issue, merged by squash so `main` keeps one commit per change.
- **Before every push:** run `pnpm check`.
