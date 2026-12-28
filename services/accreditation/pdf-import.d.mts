import type { Plan } from "./schemas";
export function extractPDF(
  buffer: ArrayBuffer,
  filename: string,
  onProgress?: (page: number, total: number) => void,
): Promise<Partial<Plan>>;
export function extractDocument(
  doc: unknown,
  filename: string,
  onProgress?: (page: number, total: number) => void,
): Promise<Partial<Plan>>;
