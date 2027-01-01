import { Role } from "@prisma/client";
import { apiSuccess } from "@/lib/api-response";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { accreditationFailure } from "@/services/accreditation/http";
import { readSupervisionBody } from "@/services/accreditation/supervision-http";
import {
  supervisionQuery,
  supervisionSchema,
} from "@/services/accreditation/supervision";
import {
  readSupervision,
  writeSupervision,
} from "@/services/accreditation/supervision-service";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    const query = supervisionQuery.parse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    return apiSuccess(await readSupervision(user, query), 200, headers);
  } catch (err) {
    return accreditationFailure(err);
  }
}
export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    const cmd = supervisionSchema.parse(await readSupervisionBody(request));
    return apiSuccess(await writeSupervision(user, cmd), 200, headers);
  } catch (err) {
    return accreditationFailure(err);
  }
}
