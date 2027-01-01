import { z } from "zod";
import { createSchoolAdminSchema } from "./provisioning-schemas";

// The invitation form uses the same bindings and identity checks as the
// existing manual-password form. Only the server issues the initial secret.
export const provisionAdminSchema = createSchoolAdminSchema
  .innerType()
  .omit({ password: true, confirmPassword: true })
  .extend({
    handoverFromId: z.string().cuid("原管理员编号无效").optional(),
  })
  .strict();

export const adminOperationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("enable") }).strict(),
  z.object({ action: z.literal("disable") }).strict(),
  z.object({ action: z.literal("reveal") }).strict(),
  z
    .object({
      action: z.literal("reset"),
      updatedAt: z.string().datetime("请刷新管理员信息后重试"),
    })
    .strict(),
  z
    .object({
      action: z.literal("handover"),
      replacementId: z.string().cuid("请选择有效的接任人"),
    })
    .strict(),
]);

export type ProvisionAdminData = z.infer<typeof provisionAdminSchema>;
export type AdminOperation = z.infer<typeof adminOperationSchema>;
