export async function computeClientPdfPreview(file: File): Promise<{
  sha256: string;
  hasPdfHeader: boolean;
  exceedsMaxSize: boolean;
}> {
  const maxBytes = 5 * 1024 * 1024;
  const exceedsMaxSize = file.size > maxBytes;
  const buf = await file.arrayBuffer();

  const headerBytes = new Uint8Array(buf.slice(0, Math.min(buf.byteLength, 1024)));
  const headerText = new TextDecoder('latin1').decode(headerBytes);
  const hasPdfHeader = headerText.includes('%PDF-');

  const digest = await crypto.subtle.digest('SHA-256', buf);
  const hashArray = Array.from(new Uint8Array(digest));
  const sha256 = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');

  return { sha256, hasPdfHeader, exceedsMaxSize };
}
