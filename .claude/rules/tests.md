---
paths: ["**/*.test.ts", "**/*.test.mjs"]
---

- Names describe behaviour. Arrange, act, assert. No real clock, network or randomness; inject them.
- Fixtures use fake names only. Never delete or skip a test to pass a check.
