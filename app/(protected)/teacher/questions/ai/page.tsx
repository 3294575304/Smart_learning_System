import { AIQuestionsPage } from "@/components/questions/ai-question-page";

export default async function AIQuestionRequirementsPage(props: {
  searchParams: Promise<{ courseId?: string }>;
}) {
  return AIQuestionsPage(props);
}
