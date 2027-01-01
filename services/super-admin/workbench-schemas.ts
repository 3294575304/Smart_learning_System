import { z } from "zod";
import { partnerSchoolIdSchema } from "./provisioning-schemas";

const page = z.coerce.number().int().min(1).max(1_000_000).default(1);

export const workbenchPageSchema = z.union([
  z
    .object({
      kind: z.enum(["teachers", "students"]),
      schoolId: partnerSchoolIdSchema,
      page,
    })
    .strict(),
  z
    .object({
      kind: z.literal("history"),
      schoolId: partnerSchoolIdSchema.optional(),
      page,
    })
    .strict(),
]);

export type WorkbenchPageQuery = z.output<typeof workbenchPageSchema>;
