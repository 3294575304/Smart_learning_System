import { Role } from "@prisma/client";
import { notFound, redirect } from "next/navigation";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { gradebookIdSchema } from "@/services/gradebook/schemas";

export default async function Page({
  params,
}: {
  params: Promise<{ courseId: string; gradebookId: string }>;
}) {
  await requirePageRole(Role.TEACHER);
  const values = await params;
  const courseId = courseIdSchema.safeParse(values.courseId);
  const gradebookId = gradebookIdSchema.safeParse(values.gradebookId);
  if (!courseId.success || !gradebookId.success) notFound();
  redirect(`/teacher/courses/${courseId.data}/gradebook/${gradebookId.data}`);
}
