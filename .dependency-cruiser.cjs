/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment:
        "Circular dependencies make modules impossible to reason about in isolation.",
      from: {},
      to: { circular: true },
    },
    {
      name: "domain-no-outward-imports",
      severity: "error",
      comment: "Domain code must not depend on AWS SDK, React, or any adapter.",
      from: { path: "/domain/" },
      to: {
        path: [
          "^@aws-sdk/",
          "(^|/)node_modules/@aws-sdk/",
          "(^|/)node_modules/react/",
          "^react$",
          "/adapters/",
        ],
      },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: {
      path: "^(node_modules|coverage|dist|cdk[.]out|[.]logs|[.]handbook|[.]claude/worktrees)(/|$)",
    },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
  },
};
