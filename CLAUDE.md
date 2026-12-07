# CertQR

QR-verified certificates for kids' coding classes. TypeScript on Node.js 24, pnpm 11 workspaces, AWS CDK.

## Commands

- `pnpm install --frozen-lockfile`: install exactly what the lockfile records.
- `pnpm check`: format, lint, types, boundaries and tests with coverage. Run before every commit.
- `pnpm check:fast`: the same without coverage. The Stop hook runs it.
- `pnpm test:fast <path>`: run one test file.
- Each step writes its full output to `.logs/<step>.log`; read the last 30 lines when a step fails.

## Folder map

- `apps/web`: authoring SPA. `services/api`: API functions. `services/render`: render worker.
- `infra`: CDK app. `docs`: requirements, architecture, ADRs, runbooks, manual test guides.
- Inside a service, top-level folders are business capabilities such as `certificates/` and `workspaces/`.
- Code under `domain/` imports no AWS SDK, framework or adapter. dependency-cruiser enforces this.

## Standing rules

1. Never merge, never push to `main`, never force push. The operator pushes and merges.
2. Never change rulesets, branch protection, workflow permissions, secrets, IAM or billing unless the task says so, and then only prepare the change for the operator.
3. Never add a dependency the task does not name; propose it instead.
4. Keep each change minimal, but never drop a test, validation, error handling or doc the task asks for.
5. Never disable, skip or weaken a check, test or hook to get a green build. Quieter output is allowed; fewer checks are not.
6. Never read `.env` files or secrets; use `.env.example`.
7. Read only the files the task names, plus files your plan justifies by name.
8. Never paste full logs; summarise and point to the file in `.logs/`.
9. Do not browse the web unless the task has a Verify step.
10. Keep the `Assisted-by: Claude Code` trailer on every commit. Never name an AI in `Co-Authored-By`, `Signed-off-by` or the author field, and never change the git identity configuration.
11. Everything in the repository is in English: British/Australian spelling, no em dashes.
12. When a task has behaviour, write the failing test first.
13. Use only fake names and synthetic data in code, tests and docs.

## Commits and pull requests

- Conventional Commits 1.0.0: lowercase imperative subject, header of 72 characters or fewer, body that explains why and the options rejected, footer `Refs: #N`.
- One logical change per commit, and every commit passes `pnpm check`.
- Branch `<type>/<issue>-<slug>`. PR body: what, why, how it was tested, risks, AI assistance, `Closes #N`.

## Model and effort

If a task does not state a model and effort, read docs/model-routing.md.

## Compact instructions

When compacting, keep the task ID and its acceptance criteria, the files changed so far, failing checks with their causes, decisions with reasons, and the remaining steps. Drop file contents that can be read again.

<!-- Maintainers: keep this file at 100 lines or fewer. Area rules live in .claude/rules/. -->
