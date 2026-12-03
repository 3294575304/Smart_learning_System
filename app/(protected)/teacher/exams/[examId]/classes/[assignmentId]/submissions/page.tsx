import {
  ExamReviewWorkspace,
  type ExamReviewPageProps,
} from "@/components/exams/exam-review-workspace";

export default function ExamSubmissionsPage(props: ExamReviewPageProps) {
  return <ExamReviewWorkspace {...props} initialTab="submissions" />;
}
