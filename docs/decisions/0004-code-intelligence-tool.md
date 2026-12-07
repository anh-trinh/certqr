---
status: accepted
date: 2026-12-07
---

# Use Serena for code intelligence, configured locally

## Context and problem statement

Claude finds symbols faster with a code intelligence tool than with text search alone. Every tool adds startup context to each session, so the choice should rest on a measurement. Two candidates were considered: Serena and the official TypeScript LSP plugin.

## Decision drivers

- Small startup context.
- Already installed on the operator's machine.
- Contributors must not need the tool.

## Considered options

- Serena
- Official TypeScript LSP plugin

## Decision outcome

Chosen option: **Serena**, because its measured startup cost is far below the 2,000-token threshold set for this choice and it is already installed.

Measured with `/context` on 2026-12-07 in this repository. A session with no MCP servers used 57.3k tokens. A session with only Serena also showed 57.3k (rounded) and added about 60 tokens of server instructions. Its tools are deferred (about 1.3k), so they are not loaded at startup. That is about 1.4k tokens at most.

The TypeScript LSP plugin was not measured: it is not installed, and installing it is an operator action. The rule was to choose the smaller candidate unless the difference is under 2,000 tokens, and then to choose Serena. Serena costs at most about 1.4k, so the difference cannot reach 2,000 and the rule picks Serena whatever the other value is.

The tool is to be configured at local scope only, so contributors do not need it and no repository file depends on it. On 2026-12-07 `claude mcp get serena` still reported user scope on the operator's machine, so this holds once the operator moves it to local scope. That move is an operator action.

### Consequences

- Good, because startup context stays small.
- Good, because the repository holds no configuration for the tool.
- Bad, because the plugin's cost is unmeasured, so the comparison is a bound, not a number.
- Neutral, because the choice can be revisited if the plugin's cost is measured later.

### Confirmation

Run `/context` in a new session and check that Serena adds well under the 2,000-token threshold, as measured above. Run `claude mcp get serena` and check that the scope is local.

## Pros and cons of the options

### Serena

- Good, because it adds about 60 tokens at startup, and 1.4k at most with deferred tools.
- Good, because it is already installed.

### Official TypeScript LSP plugin

- Good, because it is maintained by the platform.
- Bad, because its startup cost is not measured and its exact plugin name is not verified.
