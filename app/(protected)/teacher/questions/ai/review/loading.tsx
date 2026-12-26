import { TeacherPageSkeleton } from "@/components/feedback/teacher-page-skeleton";

export default function Loading() {
  return <TeacherPageSkeleton label="正在载入 AI 候选题目审核…" variant="interactive" />;
}
