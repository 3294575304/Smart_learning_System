import React from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";

type Props = {
  courseId: string;
  courseName?: string;
  classroomCount: number;
  studentCount: number;
  syllabusReady: boolean;
  fullWidth?: boolean;
};

export function CourseStartGuide({
  courseId,
  courseName,
  classroomCount,
  studentCount,
  syllabusReady,
  fullWidth = false,
}: Props) {
  const base = "/teacher/courses/" + courseId;
  const origin = { type: "workbench" as const, courseId };
  const quickSteps = [
    {
      label: "关联授课班级",
      done: classroomCount > 0,
      detail:
        classroomCount > 0
          ? `${classroomCount} 个授课班级`
          : "创建班级或关联已有班级",
      href: base + "/classrooms",
    },
    {
      label: "核对学生名单",
      done: studentCount > 0,
      detail:
        studentCount > 0 ? `${studentCount} 名学生` : "导入名单或邀请学生加入",
      href: base + "/students",
    },
    {
      label: "布置首次作业",
      done: false,
      detail: "选择题目，核对班级和截止时间",
      href: "/teacher/assignments?courseId=" + encodeURIComponent(courseId),
    },
  ];
  const current = Math.max(
    0,
    quickSteps.findIndex((step) => !step.done),
  );
  const obeSteps = [
    {
      label: syllabusReady ? "查看正式大纲" : "上传教学大纲",
      done: syllabusReady,
      detail: syllabusReady ? "已发布正式课程大纲" : "AI 自动解析章节与目标",
      href: base + "/syllabus",
    },
    {
      label: "配置考核方案",
      done: false,
      detail: "设置平时/实验/考试权重与达成度映射",
      href: base + "/assessment-scheme",
    },
    {
      label: "生成知识图谱",
      done: false,
      detail: "构建课程知识点网络并关联题库",
      href: base + "/knowledge-graph",
    },
  ];

  return (
    <section
      aria-labelledby="course-start-title"
      className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-xs ${
        fullWidth ? "" : "md:col-span-2"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="course-start-title"
            className="text-base font-semibold text-slate-900"
          >
            {courseName ? `开课指南 · ${courseName}` : "开课指南"}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            按教学需要选择「轻量快速开课」或「完整 OBE 课程建设」，随时可切换
          </p>
        </div>
        <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-800">
          下一步 · {quickSteps[current]!.label}
        </span>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-sky-200/80 bg-sky-50/35 p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              轻量教学模式
            </h3>
            <span className="rounded-md bg-sky-700 px-2 py-0.5 text-xs font-semibold text-white">
              推荐 · 3 步开课
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            跳过大纲与图谱配置，直接建班、导学生、布置作业
          </p>
          <ol className="mt-3 space-y-2">
            {quickSteps.map((step, index) => (
              <li key={step.label}>
                <Link
                  aria-current={index === current ? "step" : undefined}
                  href={withTeacherReturnOrigin(step.href, origin)}
                  className={`group flex items-center gap-2.5 rounded-xl border px-3 py-2.5 transition hover:border-sky-400 focus-visible:outline-2 focus-visible:outline-sky-700 ${
                    index === current
                      ? "border-sky-300 bg-white shadow-2xs"
                      : "border-slate-200/80 bg-white/75"
                  }`}
                >
                  {step.done ? (
                    <>
                      <CheckCircle2
                        aria-hidden
                        className="size-4 shrink-0 text-emerald-700"
                      />
                      <span className="sr-only">已有数据</span>
                    </>
                  ) : (
                    <span className="grid size-5 shrink-0 place-items-center rounded-full bg-sky-50 text-xs font-semibold text-sky-800 ring-1 ring-sky-200">
                      {index + 1}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-900">
                      {step.label}
                    </p>
                    <p className="truncate text-xs text-slate-600">
                      {step.detail}
                    </p>
                  </div>
                  <ArrowRight
                    aria-hidden
                    className="size-4 shrink-0 text-sky-700 transition-transform group-hover:translate-x-0.5"
                  />
                </Link>
              </li>
            ))}
          </ol>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              完整课程建设模式（OBE）
            </h3>
            <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-600">
              达成度 / 质量报告
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            需要分析课程目标达成度并生成期末教学质量报告时推荐
          </p>
          <ol className="mt-3 space-y-2">
            {obeSteps.map((step, index) => (
              <li key={step.label}>
                <Link
                  href={withTeacherReturnOrigin(step.href, origin)}
                  className="group flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 transition hover:border-sky-400 focus-visible:outline-2 focus-visible:outline-sky-700"
                >
                  {step.done ? (
                    <CheckCircle2
                      aria-hidden
                      className="size-4 shrink-0 text-emerald-700"
                    />
                  ) : (
                    <span className="grid size-5 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700">
                      {index + 1}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-900">
                      {step.label}
                    </p>
                    <p className="truncate text-xs text-slate-600">
                      {step.detail}
                    </p>
                  </div>
                  <ArrowRight
                    aria-hidden
                    className="size-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-sky-700"
                  />
                </Link>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
