import { Role } from "@prisma/client";

import { apiError } from "@/lib/api-response";
import { courseApiError } from "@/lib/course-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { downloadSystemTeacherCourseSyllabusTemplate } from "@/services/courses/service";

interface RouteContext {
  params: Promise<{ courseId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const { courseId } = await context.params;
  const parsedId = courseIdSchema.safeParse(courseId);
  if (!parsedId.success) {
    return apiError("课程 ID 格式无效", 400);
  }

  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const file = await downloadSystemTeacherCourseSyllabusTemplate(
      teacher.id,
      parsedId.data,
    );
    const encodedFileName = encodeURIComponent(file.fileName).replace(
      /['()*]/gu,
      (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
    );

    return new Response(new Uint8Array(file.data), {
      status: 200,
      headers: {
        "content-type": file.mimeType,
        "content-disposition": `attachment; filename="python-programming-2024-syllabus.pdf"; filename*=UTF-8''${encodedFileName}`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error: unknown) {
    return courseApiError(error);
  }
}
