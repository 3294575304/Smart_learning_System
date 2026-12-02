import { Role } from "@prisma/client";

import { courseApiError } from "@/lib/course-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { getSystemSyllabusTemplateDownload } from "@/services/courses/service";

export async function GET() {
  try {
    await requireAuthenticatedUser([Role.TEACHER]);
    const file = await getSystemSyllabusTemplateDownload();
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
