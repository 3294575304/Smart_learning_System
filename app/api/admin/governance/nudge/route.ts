import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { Role } from "@prisma/client";
import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api-response";
import { prisma } from "@/lib/prisma";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { requireUserSchoolId } from "@/services/schools/tenant";

export const dynamic = "force-dynamic";

const nudgeSchema = z.object({
  collegeId: z.string().trim().min(1).max(100),
  workspaceId: z.string().trim().min(1).max(100).optional(),
  title: z.string().trim().min(2).max(200),
  message: z.string().trim().min(2).max(1000),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN]);
    const schoolId = await requireUserSchoolId(user.id);
    const body = nudgeSchema.parse(await request.json());

    const college = await prisma.accreditationCollege.findFirst({
      where: { id: body.collegeId, schoolId },
      include: {
        workspaces: body.workspaceId
          ? { where: { id: body.workspaceId }, select: { id: true, name: true, managerIds: true } }
          : { select: { id: true, name: true, managerIds: true } },
      },
    });
    if (!college) {
      return apiError("未找到目标学院", 404);
    }

    const targetWorkspace = body.workspaceId
      ? college.workspaces.find((w) => w.id === body.workspaceId)
      : undefined;
    if (body.workspaceId && !targetWorkspace) {
      return apiError("未找到目标专业工作区", 404);
    }

    const recipientIds = [
      ...new Set([
        ...college.managerIds,
        ...(targetWorkspace?.managerIds ?? []),
      ]),
    ].filter((id) => id && id !== user.id);

    if (recipientIds.length === 0) {
      return apiError("目标学院及专业尚未配置任何有效管理员，请先前往授权中心配置负责人", 409);
    }

    const actionUrl = targetWorkspace
      ? `/teacher/accreditation/plan?workspaceId=${encodeURIComponent(targetWorkspace.id)}`
      : "/teacher/accreditation/approval";

    await prisma.$transaction(async (tx) => {
      await tx.notification.createMany({
        data: recipientIds.map((recipientId) => ({
          recipientId,
          type: "COURSE_ANNOUNCEMENT",
          sourceType: "ANNOUNCEMENT",
          sourceId: targetWorkspace?.id ?? college.id,
          title: `【校级合规督办】${body.title}`.slice(0, 200),
          content: `${college.name}${targetWorkspace ? ` · ${targetWorkspace.name}` : ""}：${body.message}`.slice(
            0,
            1000,
          ),
          actionUrl,
          deduplicationKey: `school-nudge:${crypto.randomUUID()}`,
        })),
      });

      if (targetWorkspace) {
        await tx.accreditationEvent.create({
          data: {
            workspaceId: targetWorkspace.id,
            actorId: user.id,
            action: "nudge",
            reason: `校级合规督办（通知 ${recipientIds.length} 位院/专业管理员）：${body.message}`.slice(
              0,
              2000,
            ),
            snapshot: { recipientIds, title: body.title },
          },
        });
      }
    });

    return apiSuccess(
      { sentCount: recipientIds.length },
      200,
      { "Cache-Control": "private, no-store" },
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return apiError(error.issues[0]?.message || "督办参数无效", 422);
    }
    return apiError(
      error instanceof Error ? error.message : "下发校级督办失败",
      500,
    );
  }
}
