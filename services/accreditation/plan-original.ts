import { createHash, randomUUID } from "node:crypto";
import { getStorageService } from "@/services/storage";
import { guessMimeType, readAccreditationDocument } from "./document-store";
import { AccreditationError } from "./errors";
import type { Plan } from "./schemas";

type Original = NonNullable<Plan["planOriginal"]>;
// Keep the same workspace-specific key as previously stored uploads.
function key(workspaceId: string, { id, name }: Original) {
  return (
    "accreditation/originals/" +
    createHash("sha256")
      .update(JSON.stringify([workspaceId, id, name]))
      .digest("hex")
  );
}
function valid(name: string, data: Buffer) {
  const magic = /\.pdf$/i.test(name)
    ? "255044462d"
    : /\.docx$/i.test(name)
      ? "504b0304"
      : /\.doc$/i.test(name)
        ? "d0cf11e0a1b11ae1"
        : "";
  return (
    !!magic &&
    data.subarray(0, magic.length / 2).equals(Buffer.from(magic, "hex"))
  );
}
export async function savePlanOriginal(
  workspaceId: string,
  file: File,
  buffer: Buffer,
) {
  if (
    !valid(file.name, buffer) ||
    file.name.length > 255 ||
    /[\\/\r\n]/.test(file.name) ||
    (file.type &&
      ![guessMimeType(file.name), "application/octet-stream"].includes(
        file.type,
      ))
  )
    throw new AccreditationError("请检查培养方案原件的文件名及格式");
  const ref = { id: randomUUID(), name: file.name };
  await getStorageService().save(key(workspaceId, ref), buffer);
  return ref;
}
export async function readPlanOriginal(
  workspaceId: string,
  cycleId: string,
  plan: Pick<Plan, "source" | "planOriginal">,
) {
  const ref = plan.planOriginal;
  if (ref) {
    const buffer = await getStorageService()
      .read(key(workspaceId, ref))
      .catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
    if (!buffer || !valid(ref.name, buffer)) return null;
    return {
      buffer,
      meta: {
        fileName: ref.name,
        size: buffer.length,
        mimeType: guessMimeType(ref.name),
        updatedAt: null,
        textPreview: "",
      },
    };
  }
  const stored = await readAccreditationDocument({
    workspaceId,
    cycleId,
    kind: "plan",
  });
  if (
    !stored ||
    stored.meta.workspaceId !== workspaceId ||
    stored.meta.cycleId !== cycleId ||
    !valid(stored.meta.fileName, stored.buffer)
  )
    return null;
  if (
    plan.source.replace(/(\.(?:pdf|docx?))（[^）]*）$/i, "$1") !==
    stored.meta.fileName
  )
    return null;
  return {
    ...stored,
    meta: { ...stored.meta, mimeType: guessMimeType(stored.meta.fileName) },
  };
}
