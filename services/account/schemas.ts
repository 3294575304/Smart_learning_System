import { z } from "zod";

export const bindLoginEmailSchema = z
  .object({
    email: z
      .string()
      .trim()
      .min(1, "请输入邮箱")
      .max(254, "邮箱长度不能超过 254 个字符")
      .email("请输入有效的邮箱地址")
      .transform((email) => email.toLowerCase()),
    currentPassword: z
      .string()
      .min(1, "请输入当前密码")
      .max(72, "当前密码长度不能超过 72 个字符")
      .refine(
        (password) => new TextEncoder().encode(password).length <= 72,
        "当前密码的 UTF-8 长度不能超过 72 字节",
      ),
  })
  .strict();

export type BindLoginEmailInput = z.input<typeof bindLoginEmailSchema>;
export type BindLoginEmailData = z.output<typeof bindLoginEmailSchema>;
