"use client";

import { useState } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  FileSearch,
  Merge,
  ShieldCheck,
  TriangleAlert,
  Undo2,
} from "lucide-react";
import type { Cycle, Plan } from "@/services/accreditation/schemas";
import type {
  CourseNameCandidate,
  CourseNameRef,
} from "@/services/accreditation/course-name-review";
import type { NameReviewInput } from "@/services/accreditation/course-name-actions";
import { percentage } from "@/services/accreditation/point-review";

const control =
  "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";

function highlight(name: string, other: string) {
  let left = 0,
    right = 0;
  while (left < name.length && name[left] === other[left]) left++;
  while (
    right < Math.min(name.length, other.length) - left &&
    name[name.length - right - 1] === other[other.length - right - 1]
  )
    right++;
  const diff = name.slice(left, name.length - right);
  return (
    <>
      {name.slice(0, left)}
      <mark className="rounded bg-rose-100 px-0.5 text-rose-700">
        {diff || "□"}
      </mark>
      {name.slice(name.length - right)}
    </>
  );
}

type Props = {
  plan: Plan;
  cycle: Cycle;
  pending: CourseNameCandidate[];
  disabled: boolean;
  onReview: (input: NameReviewInput) => Promise<boolean>;
};

export function CourseNameCheck({
  plan,
  cycle,
  pending,
  disabled,
  onReview,
}: Props) {
  const [reverse, setReverse] = useState(false);
  const [index, setIndex] = useState(0);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const reviewed = cycle.courseNameReviews ?? [];
  const cursor = Math.min(index, pending.length - 1);
  const item = pending[cursor];
  const total = plan.points.reduce((sum, p) => sum + p.supports.length, 0);

  async function confirm(input: NameReviewInput) {
    setSaving(true);
    setFailed(false);
    try {
      if (!(await onReview(input))) {
        setFailed(true);
        return;
      }
      setReverse(false);
      setIndex(0);
    } finally {
      setSaving(false);
    }
  }

  function summary(name: string, refs: CourseNameRef[], suggested: boolean) {
    const pages = [...new Set(refs.map((r) => r.page).filter(Boolean))];
    return (
      <article
        className={
          "min-w-0 space-y-2 rounded-xl border p-4 " +
          (suggested
            ? "border-sky-200 bg-sky-50/70"
            : "border-slate-200 bg-slate-50")
        }
      >
        <div className="flex flex-wrap justify-between gap-1 text-xs text-slate-500">
          <span className={suggested ? "font-semibold text-sky-700" : ""}>
            {suggested ? "建议统一为" : "原文名称"}
          </span>
          {pages.length > 0 && <span>第 {pages.join("、")} 页</span>}
        </div>
        <h4 className="text-lg font-bold break-words text-slate-900">
          {suggested ? name : highlight(name, reverse ? item.from : item.to)}
        </h4>
        {refs.map((r) => (
          <div
            key={r.pointId}
            className="flex flex-wrap items-center gap-2 text-xs text-slate-600"
          >
            <span className="rounded-md bg-sky-100 px-2 py-1 font-semibold text-sky-800">
              指标点 {r.pointId}
            </span>
            {plan.requirements[Number(r.pointId.split("-")[0]) - 1]} · 课程权重{" "}
            {percentage(r.weight)}%
          </div>
        ))}
      </article>
    );
  }
  const blocked = disabled || saving;
  const from = reverse ? item?.to : item?.from,
    to = reverse ? item?.from : item?.to;
  return (
    <div id="wizard-course-names" className="space-y-3 text-xs text-slate-600" aria-busy={saving}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          识别结果　
          <strong className="text-base text-sky-700">
            {plan.courses.length} 门课程
          </strong>
          　{plan.points.length} 个指标点 · {total} 条支撑关系
        </span>
        {reviewed.length > 0 && (
          <span className="text-emerald-700">
            已核对 {reviewed.length} 组课名
          </span>
        )}
      </div>
      {item && (
        <div
          className="overflow-hidden rounded-xl border border-amber-200"
          key={JSON.stringify([from, to])}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-3 text-amber-800">
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <TriangleAlert className="size-4" />
              发现 {pending.length} 组疑似重复课程
            </h3>
            {pending.length > 1 ? (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={blocked || cursor === 0}
                  className="disabled:opacity-40"
                  onClick={() => {
                    setIndex(cursor - 1);
                    setReverse(false);
                  }}
                >
                  上一组
                </button>
                {cursor + 1} / {pending.length}
                <button
                  type="button"
                  disabled={blocked || cursor === pending.length - 1}
                  className="disabled:opacity-40"
                  onClick={() => {
                    setIndex(cursor + 1);
                    setReverse(false);
                  }}
                >
                  下一组
                </button>
              </div>
            ) : (
              <span>请对照原文确认是否为同一门课</span>
            )}
          </div>
          <div className="space-y-3 p-4">
            <div className="grid items-center gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
              {summary(from, reverse ? item.toRefs : item.fromRefs, false)}
              <ArrowRight className="mx-auto size-4 rotate-90 text-slate-400 md:rotate-0" />
              {summary(to, reverse ? item.fromRefs : item.toRefs, true)}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              {item.conflict ? (
                <span className="font-medium text-amber-800">
                  {item.conflict}
                </span>
              ) : (
                <span>
                  合并后 <b>{plan.courses.length} 门</b> →{" "}
                  <b className="text-emerald-700">
                    {plan.courses.length - 1} 门
                  </b>
                  ，保留 {total} 条支撑关系及各自权重
                </span>
              )}
              {!item.conflict && (
                <button
                  className="inline-flex items-center gap-1 text-sky-700"
                  type="button"
                  disabled={blocked}
                  onClick={() => setReverse(!reverse)}
                >
                  <ArrowLeftRight className="size-3.5" />
                  交换保留名称
                </button>
              )}
            </div>
            <details>
              <summary className="cursor-pointer font-semibold text-sky-700">
                <FileSearch className="mr-1 inline size-4" />
                查看原文对照
              </summary>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {plan.points
                  .filter((p) =>
                    p.supports.some(
                      (s) => s.course === from || s.course === to,
                    ),
                  )
                  .map((p) => (
                    <div
                      key={p.id}
                      className="space-y-1 rounded-lg bg-slate-50 p-3 leading-relaxed"
                    >
                      <p className="font-semibold text-slate-800">
                        指标点 {p.id}
                        {p.page ? " · 第 " + p.page + " 页" : ""}
                      </p>
                      <p>{p.description}</p>
                      {p.supports.map((s) => (
                        <div
                          key={s.course}
                          className={
                            "flex justify-between gap-2 border-b border-slate-200 px-1 py-1 " +
                            ([from, to].includes(s.course)
                              ? "bg-sky-100 font-semibold text-sky-800"
                              : "")
                          }
                        >
                          <span>{s.course}</span>
                          <span>
                            {percentage(s.originalWeight ?? s.weight)}%
                          </span>
                        </div>
                      ))}
                    </div>
                  ))}
              </div>
            </details>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="size-4" />
              仅对本批次生效，保留原文记录
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={
                  control +
                  " border border-slate-200 bg-white hover:bg-slate-50"
                }
                disabled={blocked}
                onClick={() => void confirm({ from, to, decision: "keep" })}
              >
                保留为两门
              </button>
              <button
                type="button"
                disabled={blocked || !!item.conflict}
                onClick={() => void confirm({ from, to, decision: "merge" })}
                className={control + " bg-sky-700 text-white hover:bg-sky-800"}
              >
                <Merge className="size-4" />
                确认合并为 {plan.courses.length - 1} 门
              </button>
            </div>
          </div>
        </div>
      )}
      {reviewed.map((r) => (
        <div
          key={JSON.stringify([r.from, r.to])}
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-emerald-800"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0" />
            {r.action === "merge"
              ? "已将「" + r.from + "」合并至「" + r.to + "」"
              : "已保留「" + r.from + "」和「" + r.to + "」两门课程"}
          </span>
          <button
            type="button"
            disabled={blocked}
            onClick={() =>
              void confirm({ from: r.from, to: r.to, decision: "undo" })
            }
            className={control + " text-sky-700"}
          >
            <Undo2 className="size-3.5" />
            撤销处理
          </button>
        </div>
      ))}
      {saving && <p role="status">正在保存课名核对结果…</p>}
      {failed && (
        <p role="alert" className="text-rose-700">
          本次核对未保存，请查看页面上方的具体原因后重试。
        </p>
      )}
    </div>
  );
}
