import { createRequire } from "node:module";
import { copyFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
const require = createRequire(import.meta.url);
const worker = require.resolve("pdfjs-dist/build/pdf.worker.min.mjs");
const target = resolve("public/accreditation/pdf.worker.min.mjs");
await mkdir(dirname(target), { recursive: true });
await copyFile(worker, target);
console.log("Accreditation PDF worker matches installed pdfjs-dist.");
