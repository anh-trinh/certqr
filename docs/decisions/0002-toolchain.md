---
status: accepted
date: 2026-12-06
---

# Use pnpm workspaces, TypeScript 6 and Node check scripts

## Context and problem statement

CertQR needs one toolchain that a contributor on Windows, a Linux CI runner and Claude Code all run the same way. The checks must print little, so they cost few tokens to read.

## Considered options

- pnpm 11 workspaces, TypeScript 6, a Node check runner
- npm workspaces with `make` as the entry point
- TypeScript 7.0 from the start

## Decision outcome

Chosen option: **pnpm 11 workspaces, TypeScript 6 and a Node check runner (`tools/check.mjs`)**, because it works unchanged on Windows and Linux and prints one PASS or FAIL line per step.

- **pnpm 11** gives strict dependencies, a `minimumReleaseAge` of 1440 minutes against freshly published malicious versions, and `allowBuilds` to block install scripts by default.
- **TypeScript 6**, because TypeScript 7.0 has no programmatic API until 7.1 and typescript-eslint does not run on it. Revisit when typescript-eslint supports 7.
- **Node check runner instead of `make`**, because `make` is not installed on Windows by default.
- **PowerShell 7 as the operator shell**, with logic in Node scripts so commands match on Windows and Linux CI.
- **Node 24**, to match the Lambda runtime `nodejs24.x`.

### Consequences

- Good, because one command (`pnpm check`) runs format, lint, types, boundaries and tests.
- Good, because full output goes to `.logs/<step>.log` and only the last 30 lines of a failing step reach the terminal.
- Bad, because TypeScript 7 speed gains wait for tooling support.
- Neutral, because pinned versions move through Dependabot.

## Pros and cons of the options

### npm workspaces with make

- Good, because `make` is familiar.
- Bad, because it needs extra installs on Windows and shell differences leak in.

### TypeScript 7.0 from the start

- Good, because it is faster.
- Bad, because typescript-eslint cannot run on it yet, so linting would break.

## Language and runtime

Added on 2026-12-07. Weights from the non-functional requirements: fit 25%, security 20%, cost 15%, maintainability 15%, AI tool handling 10%, performance and limits 10%, adoption and hiring 5%. Scores are 1 to 5 and higher is better (for cost, cheaper is better).

| Option                                      | Fit | Sec | Cost | Maint | AI  | Perf | Adopt | Weighted |
| ------------------------------------------- | --- | --- | ---- | ----- | --- | ---- | ----- | -------- |
| **TypeScript on Node.js 24** (`nodejs24.x`) | 5   | 4   | 5    | 5     | 5   | 4    | 5     | **4.70** |
| Go on `provided.al2023`                     | 3   | 5   | 5    | 4     | 4   | 5    | 3     | 4.15     |
| Python 3.14                                 | 3   | 4   | 5    | 4     | 5   | 4    | 5     | 4.05     |

Evidence: `nodejs24.x` is deprecated on 30 April 2028, which covers the project. Node.js 26 arrived on Lambda in November 2026 as a public preview runtime, so it is not used until it is generally available. One language across the app, the API, the renderer (Puppeteer is a Node library) and the CDK code means one toolchain and one `check` command. The maintainer's CV shows TypeScript and Node on AWS in production, which helps review speed, but it was not a weight.
