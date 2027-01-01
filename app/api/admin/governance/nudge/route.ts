import { Role } from "@prisma/client";
import { apiSuccess } from "@/lib/api-response";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { accreditationFailure } from "@/services/accreditation/http";
import { readSupervisionBody } from "@/services/accreditation/supervision-http";
import { nudgeSchema } from "@/services/accreditation/supervision";
import { writeSupervision } from "@/services/accreditation/supervision-service";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN]);
    const data = nudgeSchema.parse(await readSupervisionBody(request));
    return apiSuccess(
      await writeSupervision(user, { ...data, operation: "issue" }),
      200,
      { "Cache-Control": "private, no-store" },
    );
  } catch (err) {
    return accreditationFailure(err);
  }
}
