import { TeacherPageSkeleton } from "@/components/feedback/teacher-page-skeleton";

export default function Loading() {
  return <TeacherPageSkeleton label="正在载入学生答卷批改…" variant="interactive" />;
}
