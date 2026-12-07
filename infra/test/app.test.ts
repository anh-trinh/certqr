import { Stack, aws_iam as iam } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { test } from "vitest";
import { createApp } from "../lib/app.ts";

test("tags taggable resources with project, environment and owner", () => {
  const stack = new Stack(createApp(), "Probe");
  new iam.Role(stack, "Role", {
    assumedBy: new iam.ServicePrincipal("lambda.amazonaws.com"),
  });

  Template.fromStack(stack).hasResourceProperties("AWS::IAM::Role", {
    Tags: [
      { Key: "environment", Value: "shared" },
      { Key: "owner", Value: "anh-trinh" },
      { Key: "project", Value: "certqr" },
    ],
  });
});
