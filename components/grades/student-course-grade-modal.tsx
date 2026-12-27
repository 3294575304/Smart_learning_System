"use client";

import type { Prisma } from "@prisma/client";
import { ArrowUpRight, Award, Scale } from "lucide-react";
import React, { useState } from "react";
import { EditorDialog } from "@/components/assignments/editor-dialog";
import { StudentPageLink } from "@/components/dashboard/student-page-link";
import { CourseGradeBreakdown } from "@/components/grades/course-grade-breakdown";

export interface StudentPublishedGradePayload {
  score: string | null;
  status: string;
  publishedAt: string;
  version: number;
  components: Prisma.JsonValue;
  snapshot: Prisma.JsonValue;
}

export interface StudentSchemeComponentWeight {
  name: string;
  weightPercent: number;
}

const STATUS_LABELS: Record<string, string> = {
  NOT_ENTERED: "尚未录入",
  ABSENT: "缺考",
  DEFERRED: "缓考",
  LEAVE: "请假",
  EXEMPT: "免修",
  CHEATING: "作弊",
  OTHER: "特殊状态",
};

const WEIGHT_COLORS = [
  "bg-sky-600",
  "bg-emerald-500",
  "bg-violet-500",
  "bg-amber-500",
  "bg-rose-500",
  "bg-teal-500",
] as const;

export function StudentCourseGradeTrigger({
  variant,
  courseName,
  classroomName,
  publishedGrade,
  schemeComponents = [],
  analyticsHref,
}: {
  variant: "pill" | "kpi-card";
  courseName: string;
  classroomName: string;
  publishedGrade: StudentPublishedGradePayload | null;
  schemeComponents?: StudentSchemeComponentWeight[];
  analyticsHref: string;
}) {
  const [open, setOpen] = useState(false);

  const isPublished = publishedGrade !== null;
  const isUpdated = isPublished && publishedGrade.version > 1;
  const hasScheme = schemeComponents.length > 0;
  const clickable = isPublished || hasScheme;

  const numericScore =
    publishedGrade?.status === "SCORED" && publishedGrade.score !== null
      ? publishedGrade.score
      : null;
  const displayScore = publishedGrade
    ? publishedGrade.status === "SCORED"
      ? (publishedGrade.score ?? "尚未录入")
      : (STATUS_LABELS[publishedGrade.status] ?? "特殊状态")
    : null;

  const topWeight = schemeComponents.reduce<StudentSchemeComponentWeight | null>(
    (best, item) =>
      !best || item.weightPercent > best.weightPercent ? item : best,
    null,
  );

  const trigger =
    variant === "pill" ? (
      isPublished ? (
        <button
          className={`relative z-20 inline-flex min-h-7 items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold tabular-nums transition focus-visible:outline-2 focus-visible:outline-sky-600 ${
            isUpdated
              ? "border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100/80"
              : "border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100/80"
          }`}
          onClick={() => setOpen(true)}
          type="button"
        >
          <Award aria-hidden="true" className="size-3.5 shrink-0" />
          <span>
            总评 {displayScore}
            {numericScore !== null ? " 分" : ""}
            {isUpdated ? " · 已更新" : ""}
          </span>
          <ArrowUpRight aria-hidden="true" className="size-3 shrink-0" />
        </button>
      ) : hasScheme ? (
        <button
          className="relative z-20 inline-flex min-h-7 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-sky-600"
          onClick={() => setOpen(true)}
          title="查看本课程考核权重构成（总评将于结课后由教师发布）"
          type="button"
        >
          <Scale aria-hidden="true" className="size-3.5 shrink-0" />
          <span>考核构成</span>
          <ArrowUpRight aria-hidden="true" className="size-3 shrink-0" />
        </button>
      ) : null
    ) : clickable ? (
      <button
        className={`flex min-w-0 flex-col justify-between rounded-xl border p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-sky-600 ${
          isPublished
            ? "border-sky-200 bg-gradient-to-br from-white to-sky-50/70"
            : "border-slate-200 bg-gradient-to-br from-white to-slate-50/80"
        }`}
        onClick={() => setOpen(true)}
        type="button"
      >
        <div className="flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1 text-xs font-semibold ${
              isPublished ? "text-sky-700" : "text-slate-600"
            }`}
          >
            {isPublished ? (
              <Award aria-hidden="true" className="size-3.5" />
            ) : (
              <Scale aria-hidden="true" className="size-3.5" />
            )}
            {isPublished ? "课程总评" : "考核构成"}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              isPublished
                ? isUpdated
                  ? "bg-teal-50 text-teal-700"
                  : "bg-emerald-50 text-emerald-700"
                : "bg-slate-100 text-slate-500"
            }`}
          >
            {isPublished
              ? isUpdated
                ? "已更新"
                : "已发布"
              : "待结课发布"}
          </span>
        </div>

        <div className="my-2">
          {isPublished ? (
            <div className="text-2xl font-extrabold tracking-tight text-sky-800 tabular-nums">
              {displayScore}
              {numericScore !== null ? (
                <span className="ml-1 text-xs font-semibold text-slate-500">
                  分
                </span>
              ) : null}
            </div>
          ) : (
            <div className="text-base font-bold text-slate-900">
              {schemeComponents.length} 项考核
              {topWeight ? (
                <span className="ml-1.5 text-xs font-semibold text-slate-500">
                  {topWeight.name} {topWeight.weightPercent}%
                </span>
              ) : null}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>
            {isPublished
              ? `${new Date(publishedGrade.publishedAt).toLocaleDateString("zh-CN")} 发布`
              : "按权重期末汇总折算"}
          </span>
          <span className="font-semibold text-sky-700">
            {isPublished ? "查看构成 →" : "查看权重 →"}
          </span>
        </div>
      </button>
    ) : (
      <div className="flex min-w-0 flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <span className="text-xs font-semibold text-slate-500">课程总评</span>
        <div className="my-2 text-lg font-bold text-slate-400">待发布</div>
        <span className="text-xs text-slate-400">结课后由教师核对发布</span>
      </div>
    );

  return (
    <>
      {trigger}
      <EditorDialog
        open={open}
        onClose={() => setOpen(false)}
        title={isPublished ? "课程总评结算单" : "课程考核构成与总评说明"}
      >
        <p className="mb-3 text-xs text-slate-500">
          {courseName} · {classroomName}
        </p>
        {isPublished ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-100 bg-gradient-to-br from-sky-50/70 to-white px-4 py-3.5">
              <div>
                <p className="text-xs text-slate-500">
                  正式课程总评（由各项考核按权重折算汇总）
                </p>
                <p className="mt-1 text-3xl font-extrabold text-sky-800 tabular-nums">
                  {displayScore}
                  {numericScore !== null ? (
                    <span className="ml-1 text-sm font-semibold text-slate-500">
                      分
                    </span>
                  ) : null}
                </p>
              </div>
              <div className="text-right">
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    isUpdated
                      ? "bg-teal-50 text-teal-700"
                      : "bg-emerald-50 text-emerald-700"
                  }`}
                >
                  {isUpdated ? "✓ 已更新" : "✓ 正式已发布"}
                </span>
                <p className="mt-1 text-[11.5px] text-slate-500">
                  {new Date(publishedGrade.publishedAt).toLocaleString("zh-CN")}{" "}
                  · 版本 {publishedGrade.version}
                </p>
              </div>
            </div>

            {hasScheme ? (
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs text-slate-500">
                  <span className="font-semibold text-slate-800">权重分布</span>
                  <span>合计 100%</span>
                </div>
                <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
                  {schemeComponents.map((comp, idx) => (
                    <span
                      key={comp.name}
                      className={WEIGHT_COLORS[idx % WEIGHT_COLORS.length]}
                      style={{ width: `${comp.weightPercent}%` }}
                      title={`${comp.name} ${comp.weightPercent}%`}
                    />
                  ))}
                </div>
              </div>
            ) : null}

            <CourseGradeBreakdown
              components={publishedGrade.components}
              snapshot={publishedGrade.snapshot}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <StudentPageLink
                href={analyticsHref}
                onClick={() => setOpen(false)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
              >
                前往该课程学习分析
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </StudentPageLink>
              <button
                className="rounded-lg bg-sky-700 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-800"
                onClick={() => setOpen(false)}
                type="button"
              >
                关闭
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200/90 bg-slate-50/80 px-4 py-3 text-xs leading-5 text-slate-600">
              <p className="font-semibold text-slate-900">
                课程总评将于结课考核结束后由教师统一发布
              </p>
              <p className="mt-1">
                总评由以下考核环节按权重折算汇总。正式发布前不展示内部预测分，你可以先按考核权重合理安排复习重点。
              </p>
            </div>

            {hasScheme ? (
              <div className="space-y-3">
                <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100">
                  {schemeComponents.map((comp, idx) => (
                    <span
                      key={comp.name}
                      className={WEIGHT_COLORS[idx % WEIGHT_COLORS.length]}
                      style={{ width: `${comp.weightPercent}%` }}
                      title={`${comp.name} ${comp.weightPercent}%`}
                    />
                  ))}
                </div>
                <div className="overflow-hidden rounded-xl border border-slate-200/90">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200/80 bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3.5 py-2.5 font-semibold">
                          考核项目
                        </th>
                        <th className="px-3.5 py-2.5 text-right font-semibold">
                          所占权重
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {schemeComponents.map((comp, idx) => (
                        <tr key={comp.name}>
                          <td className="flex items-center gap-2 px-3.5 py-2.5 font-medium text-slate-800">
                            <span
                              aria-hidden="true"
                              className={`size-2 rounded-full ${WEIGHT_COLORS[idx % WEIGHT_COLORS.length]}`}
                            />
                            {comp.name}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-bold text-slate-900 tabular-nums">
                            {comp.weightPercent}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <StudentPageLink
                href={analyticsHref}
                onClick={() => setOpen(false)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
              >
                前往该课程学习分析
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </StudentPageLink>
              <button
                className="rounded-lg bg-sky-700 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-800"
                onClick={() => setOpen(false)}
                type="button"
              >
                我知道了
              </button>
            </div>
          </div>
        )}
      </EditorDialog>
    </>
  );
}
