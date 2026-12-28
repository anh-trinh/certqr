import { useEffect, useState } from "react";
import type { Api } from "../api.ts";

interface File {
  url: string;
  fileName: string;
  bytes?: number;
}

interface Downloads {
  expiresAt: string;
  pdf: File | null;
  images: File[];
}

const isDownloads = (data: unknown): data is Downloads => {
  const found = data as Partial<Downloads> | null;
  return typeof found?.expiresAt === "string" && Array.isArray(found.images);
};

const size = (bytes: number) =>
  bytes < 1_048_576
    ? `${String(Math.ceil(bytes / 1024))} KB`
    : `${(bytes / 1_048_576).toFixed(1)} MB`;

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-AU", {
    hour: "numeric",
    minute: "2-digit",
  });

interface PanelProps {
  api: Api;
  // The job path with /downloads.
  url: string;
  // Changes when there may be more to download.
  version: string;
}

export function DownloadPanel({ api, url, version }: PanelProps) {
  const [files, setFiles] = useState<Downloads | null>(null);
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState(0);

  useEffect(() => {
    let stale = false;
    void api(url).then(({ status, data }) => {
      if (stale) return;
      const found = status === 200 && isDownloads(data) ? data : null;
      if (found) setFiles(found);
      setFailed(!found);
    });
    return () => {
      stale = true;
    };
  }, [api, url, version, asked]);

  return (
    <>
      <h4>Downloads</h4>
      {failed && (
        <p className="problem" role="alert">
          Could not get the download links.
        </p>
      )}
      {files && (
        <>
          <ul>
            {[...(files.pdf ? [files.pdf] : []), ...files.images].map(
              (file) => (
                <li key={file.url}>
                  <a href={file.url}>{file.fileName}</a>
                  {file.bytes !== undefined && <span> {size(file.bytes)}</span>}
                </li>
              ),
            )}
          </ul>
          <p>
            These links stop working at {clock(files.expiresAt)}. Files are
            deleted 30 days after they are made.
          </p>
        </>
      )}
      <button type="button" onClick={() => setAsked((count) => count + 1)}>
        Get new links
      </button>
    </>
  );
}
