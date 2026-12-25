import { TeacherPageSkeleton } from "@/components/feedback/teacher-page-skeleton";

export default function RandomPickerLoading() {
  return (
    <TeacherPageSkeleton label="正在加载随机选人名单…" variant="interactive" />
  );
}
