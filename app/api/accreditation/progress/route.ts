import { Role } from "@prisma/client";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { accreditationFailure } from "@/services/accreditation/http";
import { querySchema } from "@/services/accreditation/schemas";
import { progressFeed } from "@/services/accreditation/progress-events";
import {
  readProgressRevision,
  schoolProgressScope,
} from "@/services/accreditation/service";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    const url = new URL(request.url);
    const school = url.searchParams.get("scope") === "school";
    const { revision, ids } = school
      ? await schoolProgressScope(user)
      : await (async () => {
          const { workspaceId, cycleId } = querySchema
            .pick({ workspaceId: true, cycleId: true })
            .required()
            .parse({
              workspaceId: url.searchParams.get("workspaceId"),
              cycleId: url.searchParams.get("cycleId"),
            });
          return readProgressRevision(
            user,
            workspaceId,
            cycleId,
            url.searchParams.get("scope") === "college",
          );
        })();
    return new Response(progressFeed(ids, revision, request.signal), {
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
