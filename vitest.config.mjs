import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // CDK tests bundle the API only: the renderer's bundle installs Chromium,
    // about a minute for each file that builds a stage. render-stack.test.ts
    // bundles it.
    env: {
      CDK_CONTEXT_JSON: JSON.stringify({
        "aws:cdk:bundling-stacks": ["*/CertqrApi"],
      }),
    },
    // Worktrees are other checkouts. Relative to the root, so one still finds its own tests.
    exclude: [...configDefaults.exclude, ".claude/worktrees/**"],
    coverage: {
      provider: "v8",
      include: [
        "services/*/src/**/*.ts",
        "infra/lib/**/*.ts",
        "apps/web/src/**/*.{ts,tsx}",
      ],
      // main.tsx only wires the browser to the tested modules.
      exclude: ["**/*.test.ts", "apps/web/src/main.tsx"],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
});
