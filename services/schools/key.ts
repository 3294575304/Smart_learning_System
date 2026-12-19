import { createHash } from "node:crypto";
export function schoolKey(name: string) {
  return (
    "school_" +
    createHash("sha256").update(name.toLocaleLowerCase("zh-CN")).digest("hex")
  );
}
