import { roundHalfUp } from "@/services/gradebook/live-table-calculation";

/** 报告与教务回填只取整最终总评，保留台账与目标证据的原始精度。 */
export function reportTotal(score: number): number {
  return Math.round(score);
}

export function reportStudents<T extends { totalScore: number | null }>(
  students: readonly T[],
) {
  return students.map((student) => ({
    ...student,
    totalScore:
      student.totalScore === null ? null : reportTotal(student.totalScore),
  }));
}

export function gradeDistribution(scores: readonly number[]) {
  const count = scores.length;
  const ranges = [
    { label: "90-100", test: (score: number) => score >= 90 },
    { label: "80-89", test: (score: number) => score >= 80 && score < 90 },
    { label: "70-79", test: (score: number) => score >= 70 && score < 80 },
    { label: "60-69", test: (score: number) => score >= 60 && score < 70 },
    { label: "<60", test: (score: number) => score < 60 },
  ];
  return ranges.map((range) => {
    const rangeCount = scores.filter(range.test).length;
    return {
      label: range.label,
      count: rangeCount,
      ratio: count ? Number((rangeCount / count).toFixed(4)) : 0,
    };
  });
}

export function weightedTotal(
  components: readonly { code: string; weight: number }[],
  scores: Record<string, number | null>,
) {
  if (!components.length || components.some((c) => scores[c.code] == null))
    return null;
  return roundHalfUp(
    components.reduce((sum, c) => sum + Number(scores[c.code]) * c.weight, 0),
    2,
  );
}

export type GradeAnomalyStudent = {
  studentId: string;
  studentNo: string;
  studentName: string;
  reasons: string[];
};

export type GradeSummary = {
  scores: number[];
  total: number;
  missing: number;
  differences: number;
  weights: string;
  anomalyStudents?: GradeAnomalyStudent[];
};
