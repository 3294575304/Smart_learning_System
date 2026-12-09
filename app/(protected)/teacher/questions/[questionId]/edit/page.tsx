import { Role } from "@prisma/client";
import { notFound, redirect } from "next/navigation";

import { requirePageRole } from "@/services/auth/page-authorization";
import { questionIdSchema } from "@/services/questions/schemas";

interface EditQuestionPageProps {
  params: Promise<{ questionId: string }>;
  searchParams: Promise<{ courseId?: string; bindingKeyword?: string }>;
}

/**
 * 查看与编辑已合并为统一的「题目详情工作台」。
 * 保留 /edit 路由重定向至 ?mode=edit，兼容旧链接与收藏夹。
 */
export default async function EditQuestionPage({
  params,
  searchParams,
}: EditQuestionPageProps) {
  await requirePageRole(Role.TEACHER);
  const parsedId = questionIdSchema.safeParse((await params).questionId);
  if (!parsedId.success) notFound();

  const { courseId, bindingKeyword } = await searchParams;
  const query = new URLSearchParams({ mode: "edit" });
  if (typeof courseId === "string" && courseId) query.set("courseId", courseId);
  if (typeof bindingKeyword === "string" && bindingKeyword) {
    query.set("bindingKeyword", bindingKeyword);
  }
  redirect(`/teacher/questions/${parsedId.data}?${query.toString()}`);
}
