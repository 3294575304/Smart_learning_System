import { AIQuestionsPage } from "@/components/questions/ai-question-page";

export default async function AIQuestionReviewPage(props: {
  searchParams: Promise<{ courseId?: string; batchId?: string }>;
}) {
  return AIQuestionsPage({ ...props, stage: "review" });
}
