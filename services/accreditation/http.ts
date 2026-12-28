import "server-only";
import { Prisma } from "@prisma/client";
import { apiError } from "@/lib/api-response";
import { getErrorStatus, getSafeErrorMessage } from "@/services/auth/policy";
import { AccreditationError } from "./errors";
import { actionSchema } from "./schemas";
import { definedFieldErrors } from "@/lib/zod-errors";
import { ZodError } from "zod";

export function accreditationFailure(error: unknown) {
  if (error instanceof AccreditationError)
    return apiError(error.message, error.status);
  if (error instanceof ZodError)
    return apiError(
      "请核对表单字段、目标编号及数值范围",
      422,
      definedFieldErrors(error.flatten().fieldErrors),
    );
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    ["P2034", "P2002"].includes(error.code)
  )
    return apiError("数据已变化或存在重复记录，请刷新核对后重试", 409);
  const status = getErrorStatus(error);
  if (status >= 500)
    console.error(
      "Accreditation operation failed",
      error instanceof Error ? error.name : "Unknown",
    );
  return apiError(getSafeErrorMessage(error), status);
}

export async function readAction(request: Request, limit: number) {
  const origin = request.headers.get("origin");
  const url = new URL(request.url);
  if (!origin || origin !== url.protocol + "//" + request.headers.get("host"))
    throw new AccreditationError("请求来源无效", 403);
  if (Number(request.headers.get("content-length")) > limit)
    throw new AccreditationError("提交内容过大");
  const text = await request.text();
  if (Buffer.byteLength(text) > limit)
    throw new AccreditationError("提交内容过大");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new AccreditationError("请求格式不正确");
  }
  return actionSchema.parse(raw);
}
