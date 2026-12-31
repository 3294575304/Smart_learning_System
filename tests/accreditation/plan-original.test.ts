import { strict as assert } from "node:assert";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  readPlanOriginal,
  savePlanOriginal,
} from "../../services/accreditation/plan-original";

test("培养方案按版本读取原始字节，同名重传不覆盖旧件，缺失时不返回 JSON", async () => {
  const previous = process.env.LOCAL_UPLOAD_ROOT;
  const dir = await mkdtemp(join(tmpdir(), "plan-original-"));
  process.env.LOCAL_UPLOAD_ROOT = dir;
  try {
    const source = "培养方案.pdf";
    const upload = async (content: string) => {
      const bytes = Buffer.from(content);
      const file = new File([bytes], source, { type: "application/pdf" });
      return {
        source,
        planOriginal: await savePlanOriginal("major", file, bytes),
      };
    };
    const first = await upload("%PDF-first");
    const second = await upload("%PDF-second");
    assert.equal(
      (await readPlanOriginal("major", "2026", first))?.buffer.toString(),
      "%PDF-first",
    );
    assert.equal(
      (await readPlanOriginal("major", "2026", second))?.buffer.toString(),
      "%PDF-second",
    );
    assert.equal(await readPlanOriginal("other", "2026", first), null);
    await assert.rejects(upload("{}"));
  } finally {
    if (previous === undefined) delete process.env.LOCAL_UPLOAD_ROOT;
    else process.env.LOCAL_UPLOAD_ROOT = previous;
    await rm(dir, { recursive: true, force: true });
  }
});
