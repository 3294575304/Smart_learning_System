import { TeacherPageSkeleton } from "@/components/feedback/teacher-page-skeleton";

export default function Loading() {
  return <TeacherPageSkeleton label="正在载入考试核对与发布…" variant="wizard" />;
}
