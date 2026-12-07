import { AppStage } from "../lib/app-stage.ts";
import { createApp } from "../lib/app.ts";
import { FoundationStack, readBudgetEmail } from "../lib/foundation-stack.ts";

const app = createApp();
new FoundationStack(app, "CertqrFoundation", {
  budgetEmail: readBudgetEmail(process.env),
});
new AppStage(app, "Dev", { environment: "dev" });
