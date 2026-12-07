import { App, Tags } from "aws-cdk-lib";
import type { IConstruct } from "constructs";
import { config } from "./config.ts";

export function addDefaultTags(scope: IConstruct, environment: string): void {
  Tags.of(scope).add("project", "certqr");
  Tags.of(scope).add("environment", environment);
  Tags.of(scope).add("owner", config.owner);
}

export function createApp(): App {
  const app = new App();
  addDefaultTags(app, config.environment);
  return app;
}
