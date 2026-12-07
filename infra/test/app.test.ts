import { Stack, aws_iam as iam } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { test } from "vitest";
import { createApp } from "../lib/app.ts";

// This test pays the cold start of aws-cdk-lib, about 4 s with coverage on,
// which a busy machine pushes past the 5 s default.
const TIMEOUT_MS = 30_000;

test(
  "tags taggable resources with project, environment and owner",
  () => {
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
  },
  TIMEOUT_MS,
);
