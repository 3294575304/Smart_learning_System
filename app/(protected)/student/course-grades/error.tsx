"use client";
import { StudentPageError } from "@/components/feedback/student-page-error";
export default function ErrorState({ reset }: { reset: () => void }) {
  return <StudentPageError title="课程成绩暂时无法加载" onRetry={reset} />;
}
