"use client";

import { ChevronDown, FileText, Info, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

export interface ProfileEvidenceReferenceItem {
  evidenceId: string;
  assignmentName: string;
  questionName: string;
  score: number;
  maxScore: number;
  gradedAtLabel: string;
  revision: number;
  sourceGraphVersionNumber: number | null;
}

type EvidenceFilter = "all" | "exam" | "homework" | "missed";

function isExamSource(assignmentName: string): boolean {
  return /考试|期中|期末|测验|exam/iu.test(assignmentName);
}

function masteryToneClass(score: number | null): string {
  if (score === null) return "text-slate-400";
  if (score >= 80) return "text-emerald-700";
  if (score >= 60) return "text-sky-700";
  return "text-amber-700";
}

export function ProfileEvidenceTrigger({
  chapterLabel,
  conceptName,
  masteryScore,
  evidenceCount,
  confidencePercent,
  references,
  defaultOpen = false,
}: {
  chapterLabel: string;
  conceptName: string;
  masteryScore: number | null;
  evidenceCount: number;
  confidencePercent: number;
  references: ProfileEvidenceReferenceItem[];
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [filter, setFilter] = useState<EvidenceFilter>("all");

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const stats = useMemo(() => {
    let exam = 0;
    let homework = 0;
    let full = 0;
    let missed = 0;
    for (const item of references) {
      if (isExamSource(item.assignmentName)) exam += 1;
      else homework += 1;
      if (item.maxScore > 0 && item.score >= item.maxScore) full += 1;
      else missed += 1;
    }
    return { exam, homework, full, missed };
  }, [references]);

  const filtered = useMemo(() => {
    return references.filter((item) => {
      if (filter === "exam") return isExamSource(item.assignmentName);
      if (filter === "homework") return !isExamSource(item.assignmentName);
      if (filter === "missed")
        return !(item.maxScore > 0 && item.score >= item.maxScore);
      return true;
    });
  }, [filter, references]);

  return (
    <>
      <button
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-sky-700 transition-colors hover:border-sky-300 hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
        onClick={() => {
          setFilter("all");
          setOpen(true);
        }}
        type="button"
      >
        <FileText aria-hidden="true" className="size-3.5" />
        查看评分依据 ({evidenceCount})
      </button>

      {open ? (
        <div
          aria-labelledby="profile-evidence-modal-title"
          aria-modal="true"
          className="fixed inset-0 z-50 grid place-items-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
          onClick={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
          role="dialog"
        >
          <div className="sl-fade-slide flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div className="min-w-0">
                <h3
                  className="truncate text-base font-bold text-slate-900"
                  id="profile-evidence-modal-title"
                >
                  {conceptName} · 评分依据汇总
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">{chapterLabel}</p>
              </div>
              <button
                aria-label="关闭评分依据弹窗"
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900"
                onClick={() => setOpen(false)}
                type="button"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 border-b border-slate-200 bg-slate-50/80 px-5 py-3.5 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2">
                <p className="text-[11px] text-slate-500">当前熟练度</p>
                <p
                  className={`mt-0.5 text-base font-bold tabular-nums ${masteryToneClass(masteryScore)}`}
                >
                  {masteryScore === null ? "尚未评估" : `${masteryScore}%`}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2">
                <p className="text-[11px] text-slate-500">有效评分记录</p>
                <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                  {evidenceCount} 条
                </p>
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2">
                <p className="text-[11px] text-slate-500">结论可靠度</p>
                <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                  {confidencePercent}%
                </p>
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2">
                <p className="text-[11px] text-slate-500">得分构成</p>
                <p className="mt-1 text-xs font-semibold text-slate-800 tabular-nums">
                  满分 {stats.full} · 待提升 {stats.missed}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 px-5 py-2.5">
              {(
                [
                  ["all", `全部 (${references.length})`],
                  ["exam", `考试 (${stats.exam})`],
                  ["homework", `作业 (${stats.homework})`],
                  ["missed", `失分项 (${stats.missed})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    filter === key
                      ? "border-sky-600 bg-sky-50 font-semibold text-sky-800"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                  onClick={() => setFilter(key)}
                  type="button"
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="space-y-2 overflow-y-auto px-5 py-3.5">
              {filtered.length > 0 ? (
                filtered.map((item) => {
                  const fullScore =
                    item.maxScore > 0 && item.score >= item.maxScore;
                  const exam = isExamSource(item.assignmentName);
                  return (
                    <div
                      key={item.evidenceId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                              exam
                                ? "bg-sky-50 text-sky-800"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {item.assignmentName}
                          </span>
                          <span className="text-sm font-medium text-slate-900">
                            {item.questionName}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500 tabular-nums">
                          {item.gradedAtLabel} · 评分修订 {item.revision} ·
                          图谱版本{" "}
                          {item.sourceGraphVersionNumber ?? "历史版本"}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-lg border px-2.5 py-1 text-xs font-bold tabular-nums ${
                          fullScore
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "border-rose-200 bg-rose-50 text-rose-700"
                        }`}
                      >
                        {item.score}/{item.maxScore} 分
                      </span>
                    </div>
                  );
                })
              ) : (
                <p className="py-6 text-center text-xs text-slate-500">
                  当前筛选条件下暂无评分依据记录。
                </p>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function ProfileVersionNote({
  ruleVersion,
  graphVersionNumber,
  revisionNumber,
}: {
  ruleVersion: string;
  graphVersionNumber: number | null;
  revisionNumber: number;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="pt-1">
      <button
        aria-expanded={open}
        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
          open
            ? "border-sky-200 bg-sky-50 text-sky-800"
            : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-slate-100 hover:text-slate-800"
        }`}
        onClick={() => setOpen((prev) => !prev)}
        type="button"
      >
        <Info aria-hidden="true" className="size-3.5" />
        数据与版本说明
        <ChevronDown
          aria-hidden="true"
          className={`size-3.5 transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      <div
        aria-hidden={!open}
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
          open ? "mt-2.5 grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="overflow-hidden">
          <p className="rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5 text-xs leading-5 break-all text-slate-600">
            规则版本 {ruleVersion} · 图谱版本 {graphVersionNumber ?? "无"} ·
            快照修订 {revisionNumber}。v2 起活跃度、自我反思与编程判题纳入画像，
            历史快照的口径与指纹不同，不能与 v2 直接比较。
          </p>
        </div>
      </div>
    </div>
  );
}
