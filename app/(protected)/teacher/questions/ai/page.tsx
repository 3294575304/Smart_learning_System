import {
  AIQuestionsPage,
  type AIQuestionSearchParams,
} from "@/components/questions/ai-question-page";

export default function AIQuestionRequirementsPage(props: {
  searchParams: Promise<AIQuestionSearchParams>;
}) {
  return AIQuestionsPage(props);
}
