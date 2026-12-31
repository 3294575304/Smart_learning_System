import { Role } from "@prisma/client";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { accreditationFailure } from "@/services/accreditation/http";
import { querySchema } from "@/services/accreditation/schemas";
import { progressFeed } from "@/services/accreditation/progress-events";
import { readProgressRevision } from "@/services/accreditation/service";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    const { workspaceId, cycleId } = querySchema
      .pick({ workspaceId: true, cycleId: true })
      .required()
      .parse(Object.fromEntries(new URL(request.url).searchParams));
    const revision = await readProgressRevision(user, workspaceId, cycleId);
    return new Response(progressFeed(workspaceId, revision, request.signal), {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "private, no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    return accreditationFailure(error);
  }
}
