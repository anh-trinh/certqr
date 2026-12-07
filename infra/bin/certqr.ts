import { createApp } from "../lib/app.ts";
import { FoundationStack, readBudgetEmail } from "../lib/foundation-stack.ts";

new FoundationStack(createApp(), "CertqrFoundation", {
  budgetEmail: readBudgetEmail(process.env),
});
