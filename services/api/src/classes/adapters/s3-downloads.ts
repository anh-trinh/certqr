import { GetObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  DOWNLOAD_LINK_SECONDS,
  type DownloadLink,
} from "../domain/downloads.ts";

// The names are ASCII (downloadNames), so they need no header encoding.
export function s3Downloads(s3: S3Client, bucket: string): DownloadLink {
  return (fileKey, fileName) =>
    getSignedUrl(
      s3,
      new GetObjectCommand({
        Bucket: bucket,
        Key: fileKey,
        ResponseContentDisposition: `attachment; filename="${fileName}"`,
      }),
      { expiresIn: DOWNLOAD_LINK_SECONDS },
    );
}
