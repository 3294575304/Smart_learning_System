import { Role } from "@prisma/client";
import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { auditRequestContext } from "@/services/audit/request-context";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import {
  AuthenticationError,
  AuthorizationError,
  ResourceNotFoundError,
} from "@/services/auth/policy";
import { courseIdSchema } from "@/services/courses/schemas";
import {
  batchSetConceptObjectiveLinks,
  confirmDerivedConceptObjectiveLinks,
  deriveConceptObjectiveLinks,
  getCourseObjectiveMap,
  setConceptObjectiveLink,
} from "@/services/learner-profiles/concept-objectives";

type Context = { params: Promise<{ courseId: string }> };

const cuidSchema = z.string().trim().min(1).max(64);
const objectiveCodeSchema = z.string().trim().min(1).max(50);

const objectiveMapActionSchema = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("set"),
    conceptId: cuidSchema,
    objectiveCode: objectiveCodeSchema,
    action: z.enum(["confirm", "remove"]),
  }),
  z.object({
    operation: z.literal("batch"),
    conceptIds: z.array(cuidSchema).min(1).max(200),
    objectiveCode: objectiveCodeSchema,
    action: z.enum(["confirm", "remove"]),
  }),
  z.object({
    operation: z.literal("confirm-derived"),
    objectiveCode: objectiveCodeSchema.optional(),
    reviewVersion: z.string().trim().min(1).max(160).optional(),
  }),
  z.object({
    operation: z.literal("rederive"),
    token: z.string().regex(/^[a-f0-9]{64}$/),
  }),
]);

function handleObjectiveMapError(error: unknown) {
  if (error instanceof AuthenticationError) {
    return apiError(error.message, 401);
  }
  if (error instanceof AuthorizationError) {
    return apiError(error.message, 403);
  }
  if (error instanceof ResourceNotFoundError) {
    return apiError(error.message, 404);
  }
  console.error("Course objective-map API request failed", error);
  return apiError("知识点目标映射处理失败，请稍后重试", 500);
}

export async function GET(_request: Request, context: Context) {
  const parsedCourseId = courseIdSchema.safeParse(
    (await context.params).courseId,
  );
  if (!parsedCourseId.success) {
    return apiError("课程标识无效", 400);
  }
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const map = await getCourseObjectiveMap(teacher.id, parsedCourseId.data);
    return apiSuccess(map);
  } catch (error) {
    return handleObjectiveMapError(error);
  }
}

export async function POST(request: Request, context: Context) {
  const parsedCourseId = courseIdSchema.safeParse(
    (await context.params).courseId,
  );
  if (!parsedCourseId.success) {
    return apiError("课程标识无效", 400);
  }
  const parsedBody = objectiveMapActionSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsedBody.success) {
    return apiError("请检查目标映射操作参数", 400);
  }
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const courseId = parsedCourseId.data;
    const reqContext = auditRequestContext(request);
    const body = parsedBody.data;

    if (body.operation === "set") {
      await setConceptObjectiveLink({
        teacherId: teacher.id,
        courseId,
        conceptId: body.conceptId,
        objectiveCode: body.objectiveCode,
        action: body.action,
        context: reqContext,
      });
    } else if (body.operation === "batch") {
      await batchSetConceptObjectiveLinks({
        teacherId: teacher.id,
        courseId,
        conceptIds: body.conceptIds,
        objectiveCode: body.objectiveCode,
        action: body.action,
        context: reqContext,
      });
    } else if (body.operation === "confirm-derived") {
      const confirmed = await confirmDerivedConceptObjectiveLinks({
        teacherId: teacher.id,
        courseId,
        objectiveCode: body.objectiveCode,
        reviewVersion: body.reviewVersion,
      });
      if (confirmed === null) {
        return apiError("正式大纲或图谱版本已变化，请刷新后重试", 409);
      }
    } else if (body.operation === "rederive") {
      const applied = await deriveConceptObjectiveLinks(
        teacher.id,
        courseId,
        body.token,
        reqContext,
      );
      if (!applied) {
        return apiError("来源数据或映射已变化，请重新预览", 409);
      }
    }

    const updated = await getCourseObjectiveMap(teacher.id, courseId);
    return apiSuccess(updated);
  } catch (error) {
    return handleObjectiveMapError(error);
  }
}
