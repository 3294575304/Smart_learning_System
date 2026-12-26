import { TeacherPageSkeleton } from "@/components/feedback/teacher-page-skeleton";

export default function Loading() {
  return <TeacherPageSkeleton label="正在载入题库文件导入…" variant="wizard" />;
}
