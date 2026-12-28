import { PDFDocument } from "pdf-lib";

// One page each: a certificate that overflows onto a second page loses it here.
export async function joinFirstPages(
  files: readonly Uint8Array[],
): Promise<Uint8Array> {
  const joined = await PDFDocument.create();
  for (const file of files) {
    const [page] = await joined.copyPages(await PDFDocument.load(file), [0]);
    joined.addPage(page!);
  }
  // Plain objects, so the pages can be counted without a PDF library.
  return joined.save({ useObjectStreams: false });
}
