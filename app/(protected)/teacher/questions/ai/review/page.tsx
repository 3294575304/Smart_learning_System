import {
  AIQuestionsPage,
  type AIQuestionSearchParams,
} from "@/components/questions/ai-question-page";

export default function AIQuestionReviewPage(props: {
  searchParams: Promise<AIQuestionSearchParams>;
}) {
  return AIQuestionsPage({ ...props, stage: "review" });
}
