import { z } from "zod";
import { usageRangeSchema } from "./usage-range";

const id = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[a-zA-Z0-9_-]+$/);

export const usageReportSchema = usageRangeSchema
  .extend({
    mode: z.enum(["records", "course", "sender"]).default("records"),
    source: z.enum(["PLATFORM", "UPLOAD", "STANDALONE"]).optional(),
    courseId: id.optional(),
    senderId: id.optional(),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    status: z
      .enum([
        "succeeded",
        "pending",
        "failed",
        "fallback",
        "approved",
        "downloaded",
      ])
      .optional(),
    options: z.enum(["course", "sender"]).optional(),
    q: z
      .string()
      .trim()
      .max(80)
      .refine((value) => !value.includes("\0"))
      .optional(),
  })
  .strict()
  .refine(
    (query) => query.q === undefined || !!query.options,
    "请指定搜索类型",
  );

export type UsageReportQuery = z.output<typeof usageReportSchema>;
