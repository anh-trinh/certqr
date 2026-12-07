import { App, Tags } from "aws-cdk-lib";
import { config } from "./config.ts";

export function createApp(): App {
  const app = new App();
  Tags.of(app).add("project", "certqr");
  Tags.of(app).add("environment", config.environment);
  Tags.of(app).add("owner", config.owner);
  return app;
}
