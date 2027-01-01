import "server-only";
import { AccreditationError } from "./errors";
export async function readSupervisionBody(request: Request): Promise<unknown> {
  const url = new URL(request.url);
  if (
    request.headers.get("origin") !==
    url.protocol + "//" + request.headers.get("host")
  )
    throw new AccreditationError("请求来源无效", 403);
  const limit = 16384;
  if (Number(request.headers.get("content-length")) > limit)
    throw new AccreditationError("提交内容过大");
  const text = await request.text();
  if (Buffer.byteLength(text) > limit)
    throw new AccreditationError("提交内容过大");
  try {
    return JSON.parse(text);
  } catch {
    throw new AccreditationError("提交格式不正确");
  }
}
