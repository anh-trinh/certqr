import { S3Client } from "@aws-sdk/client-s3";
import { expect, test } from "vitest";
import { s3Downloads } from "./s3-downloads.ts";

test("signs a link that expires in 5 minutes and names the file", async () => {
  const s3 = new S3Client({
    region: "ap-southeast-2",
    credentials: { accessKeyId: "test", secretAccessKey: "test" },
  });

  const url = new URL(
    await s3Downloads(s3, "files-test")("certs/A.png", "Duc-N.png"),
  );

  expect(url.pathname).toBe("/certs/A.png");
  expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
  expect(url.searchParams.get("response-content-disposition")).toBe(
    'attachment; filename="Duc-N.png"',
  );
});
