import { z } from "zod";
import { createPartnerSchoolSchema } from "./provisioning-schemas";

export const updatePartnerSchoolSchema = z.discriminatedUnion("action", [
  createPartnerSchoolSchema.extend({ action: z.literal("edit") }),
  z.object({ action: z.literal("pause") }).strict(),
  z.object({ action: z.literal("resume") }).strict(),
]);

export const terminatePartnerSchoolSchema = z
  .object({
    confirmName: z.string().trim().min(1, "请输入学校全称").max(120),
  })
  .strict();

export type UpdatePartnerSchoolData = z.infer<typeof updatePartnerSchoolSchema>;
