import { TeacherPageSkeleton } from "@/components/feedback/teacher-page-skeleton";

export default function Loading() {
  return (
    <TeacherPageSkeleton label="正在加载知识点目标映射…" variant="table" />
  );
}
