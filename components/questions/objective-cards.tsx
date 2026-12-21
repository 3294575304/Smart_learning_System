"use client";
import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { QuestionListResult } from "@/services/questions/types";

export function ObjectiveCards({
  courses,
  origin,
  selectedCourseId = "",
}: {
  courses: NonNullable<QuestionListResult["objectiveCourses"]>;
  origin: Record<string, string>;
  selectedCourseId?: string;
}) {
  const [localId, setLocalId] = useState(origin.fromCourseId ?? "");
  const active =
    (selectedCourseId
      ? courses.find((c) => c.id === selectedCourseId)
      : courses.find((c) => c.id === localId)) ?? courses[0];
  if (!active)
    return (
      <p className="text-xs text-slate-500">
        正式大纲发布后，此处将显示课程目标和对应题量。
      </p>
    );
  const showInlineSwitcher = !selectedCourseId && courses.length > 1;
  return (
    <section
      aria-label="课程目标筛选"
      className="space-y-3 border-t border-slate-200 pt-4"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="text-base font-bold text-slate-950">按课程目标筛选</h2>
        {showInlineSwitcher ? (
          <select
            aria-label="选择课程目标所属课程"
            value={active.id}
            onChange={(event) => setLocalId(event.target.value)}
            className="h-8 max-w-full rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 text-xs font-medium text-slate-700 transition hover:border-sky-300 hover:bg-white focus:border-sky-500 focus:bg-white focus:outline-none sm:max-w-xs"
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        ) : (
          <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700">
            {active.label}
          </span>
        )}
      </div>
      <div className="grid [grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-3">
        {active.objectives.map(({ code, title, count }, index) => {
          const hue = (207 + index * 137.508) % 360;
          const params = new URLSearchParams({
            ...origin,
            view: "manage",
            courseId: active.id,
            objectiveCode: code,
          });
          return (
            <Link
              key={code}
              href={"/teacher/questions?" + params}
              className="group flex min-w-0 flex-col justify-between gap-3 rounded-xl border p-4 transition hover:shadow-md"
              style={{
                backgroundColor: `hsl(${hue} 85% 97%)`,
                borderColor: `hsl(${hue} 62% 87%)`,
                color: `hsl(${hue} 75% 31%)`,
              }}
            >
              <div className="flex items-center gap-2 text-sm font-semibold">
                <span className="shrink-0">{code}</span>
                <span className="truncate text-slate-700" title={title}>
                  {title}
                </span>
              </div>
              <div className="flex items-center gap-1 text-xs">
                <strong className="text-2xl tabular-nums">{count}</strong>题
                <span className="ml-auto group-hover:underline">查看题目</span>
                <ArrowRight aria-hidden className="size-4" />
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
