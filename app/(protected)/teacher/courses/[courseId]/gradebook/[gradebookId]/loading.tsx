import { TeacherPageSkeleton } from "@/components/feedback/teacher-page-skeleton";

export default function Loading() {
  return (
    <TeacherPageSkeleton label="正在加载班级形成性评价数据…" variant="table" />
  );
}
