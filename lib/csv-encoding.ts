import { TextDecoder } from "node:util";

const CSV_ENCODINGS = ["utf-8", "gb18030"] as const;

export function decodeCsvBuffer(data: Uint8Array): string | null {
  for (const encoding of CSV_ENCODINGS) {
    try {
      return new TextDecoder(encoding, { fatal: true })
        .decode(data)
        .replace(/^\uFEFF/u, "");
    } catch {
      // Try the next supported encoding.
    }
  }

  return null;
}
