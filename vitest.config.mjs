import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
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
