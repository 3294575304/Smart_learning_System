import { Role } from "@prisma/client";
import { apiError } from "@/lib/api-response";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { getErrorStatus, getSafeErrorMessage } from "@/services/auth/policy";
import { workspaceStream } from "@/services/dashboard/workspace-events";

export async function GET(request: Request) {
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    return new Response(workspaceStream(teacher.id, request.signal), {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "private, no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    return apiError(getSafeErrorMessage(error), getErrorStatus(error));
  }
}
