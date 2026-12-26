import { TeacherPageSkeleton } from "@/components/feedback/teacher-page-skeleton";

export default function Loading() {
  return <TeacherPageSkeleton label="正在载入班级名单导入向导…" variant="wizard" />;
}
