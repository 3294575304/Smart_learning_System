import {
  ExamReviewWorkspace,
  type ExamReviewPageProps,
} from "@/components/exams/exam-review-workspace";

export default function ExamResultsPage(props: ExamReviewPageProps) {
  return <ExamReviewWorkspace {...props} initialTab="results" />;
}
