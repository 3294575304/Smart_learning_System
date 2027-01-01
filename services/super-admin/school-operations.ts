import "server-only";

import { AuditAction, Prisma, type School } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeSystemConfigAuditLog } from "@/services/audit/repository";
import type { AuditRequestContext } from "@/services/audit/types";
import { schoolKey } from "@/services/schools/key";
import { requireSuperAdmin } from "./access";
import { ProvisioningError } from "./provisioning-errors";
import { partnerSchoolIdSchema } from "./provisioning-schemas";
import { lockSchool } from "./school-lock";
import {
  updatePartnerSchoolSchema,
  type UpdatePartnerSchoolData,
} from "./school-operations-schemas";

const schoolSelect = {
  id: true,
  name: true,
  provinceCode: true,
  pausedAt: true,
} as const;

function auditSchool(school: Pick<School, keyof typeof schoolSelect>) {
  return {
    schoolId: school.id,
    schoolName: school.name,
    provinceCode: school.provinceCode,
    pausedAt: school.pausedAt?.toISOString() ?? null,
  };
}

export async function updatePartnerSchool(
  actorId: string,
  rawSchoolId: string,
  input: UpdatePartnerSchoolData,
  context: AuditRequestContext,
) {
  const schoolId = partnerSchoolIdSchema.parse(rawSchoolId);
  const data = updatePartnerSchoolSchema.parse(input);
  try {
    return await prisma.$transaction(async (tx) => {
      await requireSuperAdmin(tx, actorId);
      const school = await lockSchool(tx, schoolId);
      let changes: Prisma.SchoolUpdateInput;
      let summary: string;
      if (data.action === "edit") {
        const duplicate = await tx.school.findFirst({
          where: {
            id: { not: schoolId },
            name: { equals: data.name, mode: "insensitive" },
          },
          select: { id: true },
        });
        if (duplicate) throw new ProvisioningError("该学校已存在，请核对名称");
        changes = {
          name: data.name,
          provinceCode: data.provinceCode,
          ...(school.name !== data.name ? { key: schoolKey(data.name) } : {}),
        };
        summary =
          school.name === data.name
            ? `更新学校信息：${school.name}`
            : `学校更名：${school.name} → ${data.name}`;
      } else {
        const pause = data.action === "pause";
        if (pause === Boolean(school.pausedAt))
          throw new ProvisioningError(
            pause ? "该校已暂停合作，请刷新" : "该校已恢复合作，请刷新",
          );
        changes = { pausedAt: pause ? new Date() : null };
        summary = `${pause ? "暂停" : "恢复"}合作：${school.name}`;
        // 保留成员原始状态。恢复时也清理会话，避免历史会话随合作恢复而重新可用。
        await tx.authSession.deleteMany({
          where: { user: { schoolId } },
        });
      }
      const updated = await tx.school.update({
        where: { id: schoolId },
        data: changes,
        select: schoolSelect,
      });
      await writeSystemConfigAuditLog(tx, {
        actorId,
        action: AuditAction.SYSTEM_CONFIG_UPDATED,
        targetId: schoolId,
        summary,
        beforeData: auditSchool(school),
        afterData: auditSchool(updated),
        context,
      });
      return updated;
    });
  } catch (error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      throw new ProvisioningError("该学校已存在，请刷新学校目录");
    throw error;
  }
}
