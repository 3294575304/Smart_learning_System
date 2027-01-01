import type { Cycle, Plan } from "./schemas";

type PlanCourse = Plan["courses"][number];
type CourseCategory = NonNullable<PlanCourse["category"]>;

// 申报表中的教师栏是原文，不能用来判定是否关联了平台账号。
export function cleanTeacherName(name?: string): string {
  const value = name?.trim() ?? "";
  return /^模拟(?:教师|老师)?$/u.test(value) ? "" : value;
}

export function assignedTeacherName(course: PlanCourse, accountName?: string) {
  return course.teacherId
    ? cleanTeacherName(accountName || course.teacher)
    : "";
}

const PUBLIC_COURSE_PATTERN =
  /高等数学|大学物理|大学英语|体育|思政|思想道德|中国近现代史|马克思主义|习近平|毛泽东|形势与政策|军事|心理|创新创业|劳动教育|职业规划|线性代数|概率论|复变函数|物理实验/i;
const PRACTICE_COURSE_PATTERN =
  /课程设计|实习|实训|毕业设计|毕业论文|综合实践|实验|竞赛/i;

export function inferCourseCategory(
  name: string,
  saved?: CourseCategory,
): CourseCategory {
  if (saved) return saved;
  if (PUBLIC_COURSE_PATTERN.test(name)) return "PUBLIC";
  if (PRACTICE_COURSE_PATTERN.test(name)) return "PRACTICE";
  return "CORE";
}

// 培养方案的课程来源与某次实际报送的成绩来源分开判断。
export function planCourseSource(course: PlanCourse, cycle?: Cycle) {
  const category = inferCourseCategory(course.name, course.category);
  const collaboration = cycle?.collaborations?.find(
    (item) =>
      item.course === course.name &&
      (item.status === "已通过" ||
        item.status === "待审批" ||
        item.status === "待本院确认"),
  );
  const sourceLabel = course.sourceCourseId
    ? "平台课程"
    : collaboration
      ? collaboration.status === "已通过"
        ? "跨院协作"
        : "跨院协作待审批"
      : category === "PUBLIC"
        ? "外院课程"
        : "文件导入";
  const linkRestriction = collaboration
    ? "跨院协作中"
    : cycle?.bindings?.[course.name]
      ? "已直连成绩台账"
      : cycle?.submitted[course.name]
        ? "已报送"
        : category === "PUBLIC"
          ? "外院课程"
          : "";
  return { effectiveCategory: category, sourceLabel, linkRestriction };
}
