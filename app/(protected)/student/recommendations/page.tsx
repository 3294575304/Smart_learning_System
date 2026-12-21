import { StudentHomeBack } from "@/components/dashboard/student-home-back";
import { readHomeReturn } from "@/services/student-experience/home-navigation";
import { StudentAnalysisReturnLink } from "@/components/dashboard/student-analysis-return-link";
import { readStudentAnalysisReturn } from "@/services/student-experience/analysis-navigation";
import { StudentCourseReturnLink } from "@/components/dashboard/student-course-return-link";
import { StudentPageHeader } from "@/components/dashboard/student-page-header";
import { practiceSetQuerySchema } from "@/services/practice-sets/types";
import { notFound, redirect } from "next/navigation";
import { Role } from "@prisma/client";
import { PracticeCenterTabs } from "@/components/recommendations/practice-center-tabs";
import { PracticeSetCenter } from "@/components/recommendations/practice-set-center";
import { listPracticeSets } from "@/services/practice-sets/service";
import { CoursePracticeCenter } from "@/components/recommendations/course-practice-center";
import { LearningAssistantPanel } from "@/components/recommendations/learning-assistant-panel";
import { SelfReflectionPanel } from "@/components/recommendations/self-reflection-panel";
import { requirePageRole } from "@/services/auth/page-authorization";
import { listStudentPracticeCourses } from "@/services/course-recommendations/service";
import { hasActiveExamAttempt } from "@/services/exams/assistant-policy";
import { listSelfReflections } from "@/services/self-reflections/service";

interface Props {
  searchParams: Promise<{
    section?: string | string[];
    returnTo?: string | string[];
    page?: string | string[];
    kind?: string | string[];
    keyword?: string | string[];
    cursor?: string | string[];
    status?: string | string[];
    courseId?: string | string[];
    classroomId?: string | string[];
    conceptId?: string | string[];
    chapterId?: string | string[];
    analysisReturn?: string | string[];
    objectiveCode?: string | string[];
    template?: string | string[];
    mode?: string | string[];
    view?: string | string[];
  }>;
}

function firstQueryValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function StudentRecommendationsPage({
  searchParams,
}: Props) {
  const student = await requirePageRole(Role.STUDENT);
  const query = await searchParams;
  const analysisReturn = readStudentAnalysisReturn(query.analysisReturn);
  if (firstQueryValue(query.view) === "favorites") {
    const params = new URLSearchParams({ view: "favorites" });
    const courseId = firstQueryValue(query.courseId);
    if (courseId) params.set("courseId", courseId);
    redirect(`/student/wrong-questions?${params}`);
  }
  const initialClassroomId = firstQueryValue(query.classroomId);
  const initialCourseId =
    firstQueryValue(query.courseId) === "GENERAL"
      ? undefined
      : firstQueryValue(query.courseId);
  const initialConceptId = firstQueryValue(query.conceptId);
  const initialChapterId = firstQueryValue(query.chapterId);
  const initialChapterIds = Array.isArray(query.chapterId)
    ? query.chapterId
    : [];
  const initialObjectiveCode = firstQueryValue(query.objectiveCode);
  const template = firstQueryValue(query.template);
  const initialTemplate =
    template === "TRUE_FALSE10" || template === "PYTHON5"
      ? template
      : "CHOICE20";
  const initialMode =
    firstQueryValue(query.mode) === "TEST" ? "TEST" : "PRACTICE";
  const activeView =
    firstQueryValue(query.view) === "generate"
      ? "generate"
      : firstQueryValue(query.view) === "assistant"
        ? "assistant"
        : "recommended";
  const listQuery = practiceSetQuerySchema.parse({
    courseId: initialCourseId,
    section: firstQueryValue(query.section),
    page: firstQueryValue(query.page),
    kind: firstQueryValue(query.kind),
    keyword: firstQueryValue(query.keyword),
    status: firstQueryValue(query.status),
  });
  const [result, practiceCourses, examActive] = await Promise.all([
    activeView === "recommended" ? listPracticeSets(student, listQuery) : null,
    activeView !== "recommended" ? listStudentPracticeCourses(student.id) : [],
    activeView === "assistant" ? hasActiveExamAttempt(student.id) : false,
  ]);
  if (
    activeView !== "recommended" &&
    (initialCourseId || initialClassroomId) &&
    !practiceCourses.some(
      (item) =>
        (!initialCourseId || item.courseId === initialCourseId) &&
        (!initialClassroomId || item.classroomId === initialClassroomId),
    )
  )
    notFound();
  const reflectionOption =
    practiceCourses.find(
      (item) =>
        (!initialCourseId || item.courseId === initialCourseId) &&
        (!initialClassroomId || item.classroomId === initialClassroomId),
    ) ?? practiceCourses[0];
  const reflectionCourse = reflectionOption?.courseId ?? null;
  const reflections =
    activeView === "assistant" && !examActive && reflectionCourse
      ? await listSelfReflections(student.id, reflectionCourse)
      : [];

  return (
    <section className="st-practice-workspace mx-auto max-w-[1440px] min-w-0 space-y-4">
      <PracticeCenterTabs
        header={
          <StudentPageHeader
            actions={
              readHomeReturn(query.returnTo) ||
              (!analysisReturn && !(initialCourseId && initialClassroomId)) ? (
                <StudentHomeBack returnTo={query.returnTo} />
              ) : analysisReturn ? (
                <StudentAnalysisReturnLink href={analysisReturn} />
              ) : (
                <StudentCourseReturnLink
                  hideFallback
                  courseId={initialCourseId}
                  classroomId={initialClassroomId}
                />
              )
            }
            title="自主练习"
            description="按薄弱章节生成专项练习、巩固提升或进行深度 AI 课程答疑，不计入正式课程成绩。"
          />
        }
        initialView={activeView}
        assistant={
          activeView === "assistant" ? (
            <LearningAssistantPanel
              key={`${initialCourseId}:${initialConceptId}`}
              initialAvailable={!examActive}
              courses={practiceCourses}
              initialCourseId={initialCourseId}
              initialConceptId={initialConceptId}
              reflectionHistory={
                reflectionOption ? (
                  <SelfReflectionPanel
                    historyOnly
                    classroomId={reflectionOption.classroomId}
                    courseId={reflectionOption.courseId}
                    initialReflections={reflections}
                  />
                ) : undefined
              }
            />
          ) : null
        }
        practice={
          result ? (
            <PracticeSetCenter
              key={JSON.stringify(result)}
              initialResult={result}
              initialQuery={{ ...listQuery, section: result.section }}
            />
          ) : null
        }
        generation={
          activeView === "generate" ? (
            <section
              aria-labelledby="generate-practice-heading"
              className="st-practice-generation space-y-4"
            >
              <header>
                <h2 className="font-semibold" id="generate-practice-heading">
                  生成练习
                </h2>
                <p className="mt-1 text-sm text-gray-500">
                  选择课程和练习范围，确认条件后开始。也可以根据近期答题获取推荐。
                </p>
              </header>
              <CoursePracticeCenter
                studentId={student.id}
                key={`${initialClassroomId}:${initialCourseId}:${initialConceptId}:${JSON.stringify(initialChapterIds)}:${initialChapterId}:${initialMode}:${initialObjectiveCode}:${initialTemplate}`}
                courses={practiceCourses}
                initialClassroomId={initialClassroomId}
                initialChapterId={initialChapterId}
                initialChapterIds={initialChapterIds}
                initialObjectiveCode={initialObjectiveCode}
                initialTemplate={initialTemplate}
                initialMode={initialMode}
                initialConceptId={initialConceptId}
                initialCourseId={initialCourseId}
              />
            </section>
          ) : null
        }
      />
    </section>
  );
}
