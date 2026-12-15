import { InvokeCommand, type LambdaClient } from "@aws-sdk/client-lambda";
import { GetObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  PREVIEW_LINK_SECONDS,
  type LibraryReader,
  type PreviewLinks,
  type PreviewRenderer,
} from "../domain/preview.ts";

// The renderer's own answer is checked: its key becomes a signed link.
const PREVIEW_KEY = /^previews\/[\w-]+\.png$/;

export function lambdaRenderer(
  lambda: LambdaClient,
  functionName: string,
): PreviewRenderer {
  return {
    async render(templateKey, values) {
      const response = await lambda.send(
        new InvokeCommand({
          FunctionName: functionName,
          InvocationType: "RequestResponse",
          Payload: JSON.stringify({
            templateKey,
            values,
            format: "png",
            prefix: "previews",
          }),
        }),
      );
      if (response.FunctionError) {
        throw new Error(`render failed: ${response.FunctionError}`);
      }
      const answer = JSON.parse(new TextDecoder().decode(response.Payload)) as {
        key?: unknown;
      };
      if (typeof answer.key !== "string" || !PREVIEW_KEY.test(answer.key)) {
        throw new Error("render gave an unexpected answer");
      }
      return answer.key;
    },
  };
}

export function s3Links(s3: S3Client, bucket: string): PreviewLinks {
  return {
    link: (fileKey) =>
      getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: fileKey }), {
        expiresIn: PREVIEW_LINK_SECONDS,
      }),
  };
}

export function s3Library(s3: S3Client, bucket: string): LibraryReader {
  return {
    async read(id) {
      const { Body } = await s3.send(
        new GetObjectCommand({ Bucket: bucket, Key: `library/${id}.html` }),
      );
      if (!Body) throw new Error(`library template ${id} has no body`);
      return Body.transformToString();
    },
  };
}
