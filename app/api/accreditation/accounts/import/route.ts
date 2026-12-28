import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import { accreditationFailure } from "@/services/accreditation/http";
import { batchImportCollegeTeachersFromFile } from "@/services/accreditation/role-provisioning";
import { requireAuthenticatedUser } from "@/services/auth/authorization";

export const dynamic = "force-dynamic";
const MAX_BYTES = 10 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const actor = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    const form = await request.formData();
    const file = form.get("file");
    const collegeId = String(form.get("collegeId") ?? "").trim();
    if (!collegeId) {
      return apiError("请指定所属学院", 400);
    }
    if (!(file instanceof File) || file.size < 1 || file.size > MAX_BYTES) {
      return apiError("请上传 10 MB 以内的 Excel (.xlsx/.xls) 或 CSV 文件", 400);
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await batchImportCollegeTeachersFromFile(
      actor,
      collegeId,
      buffer,
      file.name,
    );
    return apiSuccess(result, 200, { "Cache-Control": "private, no-store" });
  } catch (error) {
    return accreditationFailure(error);
  }
}
