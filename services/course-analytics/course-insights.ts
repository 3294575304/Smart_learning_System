import { compareObjective } from "./objective-comparison";
import { prisma } from "@/lib/prisma";
import { getPilotAIProvider } from "@/services/ai/gateway";
import { z } from "zod";
import { getTeacherCourseObjectiveAnalytics } from "./objective-diagnostics";
import type { ObjectiveMetricMode } from "./objective-calculations";

const sentence = z.string().trim().min(1).max(120);
const resultSchema = z
  .object({ finding: sentence, action: sentence, check: sentence })
  .strict();
export async function diagnoseCourse(
  teacherId: string,
  courseId: string,
  mode: ObjectiveMetricMode,
) {
  const course = await getTeacherCourseObjectiveAnalytics(
    teacherId,
    courseId,
    undefined,
    { section: "ALL" },
  );
  const history = await previousCourse(teacherId, courseId);
  const rows = course.objectives.flatMap((o, i) => {
    const index = o.byMode[mode].all;
    return index === null
      ? []
      : [
          {
            number: i + 1,
            title: o.title,
            previous: compareObjective(o, index, mode, history?.rows).previous,
            index,
            target: o.thresholdIndex,
            assessed: o.distributionByMode[mode].assessedTotal,
            unmet: o.distributionByMode[mode].fail,
            weak: o.weakConcepts.filter(
              (k) => k.averageMastery !== null && k.averageMastery < 75,
            ).length,
            weakConcepts: o.weakConcepts
              .filter((k) => k.averageMastery !== null && k.averageMastery < 75)
              .slice(0, 6)
              .map((k) => ({
                name: k.name,
                mastery: k.averageMastery,
                wrongStudents: k.wrongStudentCount,
              })),
            recent: o.trend.slice(-3).map((t) => t.value),
          },
        ];
  });
  if (!rows.length) return null;
  const { provider } = await getPilotAIProvider({
    actorId: teacherId,
    capability: "course_diagnosis",
  });
  if (!provider?.diagnoseCourse) return null;
  try {
    const result = resultSchema.safeParse(
      await provider.diagnoseCourse(JSON.stringify({ mode, rows }), {
        signal: AbortSignal.timeout(15000),
      }),
    );
    if (!result.success) return null;
    if (
      !rows.some((r) => r.previous != null) &&
      /往届|上届|上期|往期|历届|同比|环比|较去年|上学期/u.test(
        Object.values(result.data).join(""),
      )
    )
      return null;
    const metadata = {
      source: "course_objectives",
      model: provider.model,
      promptVersion: "course_diagnosis_v4",
      ruleVersion: "1",
      confidence: "unverified",
    };
    console.info("course_diagnosis", metadata);
    return { ...result.data, metadata };
  } catch {
    return null;
  }
}

function termOrder(term: string) {
  const match = /^(\d{4})[-/](\d{4})[-/]([123])$/.exec(term.trim());
  return match && Number(match[2]) === Number(match[1]) + 1
    ? Number(match[1]) * 10 + Number(match[3])
    : null;
}
export async function previousCourse(teacherId: string, courseId: string) {
  const current = await prisma.course.findFirst({
    where: { id: courseId, teacherId },
    select: { templateId: true, courseNo: true, term: true },
  });
  if (!current) return null;
  const order = termOrder(current.term);
  if (!order) return null;
  const candidates = await prisma.course.findMany({
    where: {
      teacherId,
      templateId: current.templateId,
      courseNo: current.courseNo,
      id: { not: courseId },
    },
    select: { id: true, term: true },
  });
  const earlier = candidates
    .map((c) => ({ ...c, order: termOrder(c.term) ?? 0 }))
    .filter((c) => c.order > 0 && c.order < order)
    .sort((a, b) => b.order - a.order);
  const prior = earlier[0];
  if (!prior || earlier[1]?.order === prior.order) return null;
  const data = await getTeacherCourseObjectiveAnalytics(
    teacherId,
    prior.id,
    undefined,
    { section: "ALL" },
  );
  return {
    term: prior.term,
    rows: data.objectives.map((o) => ({
      code: o.code,
      title: o.title,
      formal: o.byMode.formal.all,
      process: o.byMode.process.all,
      blended: o.byMode.blended.all,
    })),
  };
}
