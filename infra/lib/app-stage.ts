import { Stage } from "aws-cdk-lib";
import type { Construct } from "constructs";
import { ApiStack } from "./api-stack.ts";
import { addDefaultTags } from "./app.ts";
import { AuthStack } from "./auth-stack.ts";
import { config, type DeployEnvironment } from "./config.ts";
import { DataStack } from "./data-stack.ts";
import { EdgeStack } from "./edge-stack.ts";
import { RenderStack } from "./render-stack.ts";

export interface AppStageProps {
  environment: DeployEnvironment;
}

export class AppStage extends Stage {
  readonly data: DataStack;
  readonly auth: AuthStack;
  readonly edge: EdgeStack;
  readonly api: ApiStack;
  readonly render: RenderStack;

  constructor(scope: Construct, id: string, props: AppStageProps) {
    super(scope, id, {
      env: { account: config.account, region: config.region },
    });
    // The app's tags stop at a stage boundary.
    addDefaultTags(this, props.environment);
    this.data = new DataStack(this, "CertqrData", props.environment);
    this.edge = new EdgeStack(this, "CertqrEdge", props.environment);
    this.auth = new AuthStack(this, "CertqrAuth", {
      environment: props.environment,
      webUrl: this.edge.appUrl,
    });
    this.api = new ApiStack(this, "CertqrApi", {
      environment: props.environment,
      httpApiId: this.edge.httpApiId,
      issuerUrl: this.auth.issuerUrl,
      clientId: this.auth.clientId,
      webUrl: this.edge.appUrl,
    });
    // The function names the table, so deploy the table first.
    this.api.addStackDependency(this.data);
    this.render = new RenderStack(this, "CertqrRender", props.environment);
    this.render.addStackDependency(this.data);
  }
}
