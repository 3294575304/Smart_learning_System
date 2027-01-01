import { z } from "zod";
import { partnerSchoolIdSchema } from "./provisioning-schemas";

const day = 86_400_000;
export const usageRangeSchema = z
  .object({
    from: z.string().date().min(10),
    to: z.string().date().min(10),
    schoolId: partnerSchoolIdSchema
      .refine((value) => !value.includes("\0"))
      .optional(),
  })
  .strict();
export type UsageRange = z.output<typeof usageRangeSchema>;

/** 北京时间，含结束当天；跨月、跨年都按完整自然日。 */
export function recentDays(today: string, count: number) {
  return {
    from: new Date(Date.parse(today) - (count - 1) * day)
      .toISOString()
      .slice(0, 10),
    to: today,
  };
}
export function getUsageRange({ from, to }: UsageRange) {
  const start = new Date(from + "T00:00:00+08:00");
  const end = new Date(Date.parse(to + "T00:00:00+08:00") + day);
  return { start, end };
}
export function validUsageRange(query: UsageRange, now = new Date()) {
  const { start, end } = getUsageRange(query);
  const length = end.getTime() - start.getTime();
  return (
    length > 0 &&
    length <= 31 * day &&
    end.getTime() - day <= now.getTime() &&
    query.from >= "2000-01-01"
  );
}
export function beijingDay(date: Date, offset = 0) {
  return new Date(date.getTime() + 8 * 3_600_000 + offset * day)
    .toISOString()
    .slice(0, 10);
}
