"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, Crosshair, ListChecks, Search, X } from "lucide-react";
import type { Plan } from "@/services/accreditation/schemas";
import {
  issueCategories,
  issueHits,
  issueLabel,
  type WizardIssue,
} from "@/services/accreditation/wizard-issues";

export function revealIssue(id: string, field?: string) {
  requestAnimationFrame(() => {
    const row = document.getElementById(id);
    if (!row) return;
    const focus = (field && row.querySelector<HTMLElement>(field)) || row;
    if (focus === row) row.tabIndex = -1;
    focus.focus({ preventScroll: true });
    row.scrollIntoView({ block: "center", inline: "nearest" });
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      row.animate(
        [
          { boxShadow: "inset 0 0 0 2px #0284c7", backgroundColor: "#e0f2fe" },
          {
            boxShadow: "inset 0 0 0 2px transparent",
            backgroundColor: "transparent",
          },
        ],
        { duration: 2400 },
      );
    }
  });
}

const button =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-sky-800 hover:border-sky-300 hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 disabled:cursor-not-allowed disabled:opacity-50";

function actionLabel(issue: WizardIssue) {
  if (issue.field === "source") return "核对来源";
  if (issue.field === "score" && !issue.rowId) return "定位补录";
  if (issue.field === "upload") return "定位上传";
  if (issue.step === 4 || issue.rowId) return "定位修改";
  return "定位到第 " + issue.step + " 步";
}

type Props = {
  issues: WizardIssue[];
  plan: Plan;
  onLocate: (issue: WizardIssue) => void;
  title?: string;
  label?: string;
  disabled?: boolean;
  reviewDirty?: boolean;
};

export function IssueList({
  issues,
  plan,
  onLocate,
  title = "评价数据核对问题",
  label,
  disabled = false,
  reviewDirty = false,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  useEffect(() => {
    if (!open || !issues.length) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open, issues.length]);
  if (!issues.length) return null;
  const matches = open ? issueHits(issues, plan, query) : [];
  const kinds = Array.from(new Set(issues.map((i) => i.field ?? "other")));
  const shown =
    kind === "all"
      ? matches
      : matches.filter((i) => (i.field ?? "other") === kind);
  const blocked = (issue: WizardIssue) =>
    disabled || (reviewDirty && issue.step !== 4);
  const first = shown.find((issue) => !blocked(issue));
  function locate(issue: WizardIssue) {
    if (blocked(issue)) return;
    dialog.current?.close();
    onLocate(issue);
  }
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className={button + " border-sky-200 text-sky-700"}
        disabled={disabled}
        onClick={() => {
          setQuery("");
          setKind("all");
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        <ListChecks aria-hidden size={16} />
        {label ?? `查看问题（${issues.length}）`}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={heading}
        className="m-auto max-h-[92dvh] w-[min(980px,calc(100%-1.5rem))] max-w-none overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-left text-slate-900 shadow-2xl backdrop:bg-slate-900/30 backdrop:backdrop-blur-xs"
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div className="flex max-h-[91dvh] flex-col overflow-auto text-xs font-normal">
          <div className="flex items-start justify-between gap-2 px-4 pt-4 sm:px-6 sm:pt-5">
            <div className="min-w-0">
              <h3
                id={heading}
                className="flex flex-wrap items-center gap-2 text-base font-bold"
              >
                <ListChecks className="text-sky-700" aria-hidden size={19} />
                {title}
                <span className="rounded-md bg-sky-50 px-2 py-1 text-xs text-sky-800">
                  {issues.length} 项
                </span>
              </h3>
              <p className="mt-1.5 leading-5 text-slate-600">
                {reviewDirty
                  ? "正在试算。请先保存或还原本次修改，再前往其他步骤。"
                  : title === "评价数据核对问题"
                    ? "这里只列出需要单独核对的问题。课程报告的报送进度在第三步查看。"
                    : "选择一项，定位到对应的课程、文件或输入框。"}
              </p>
            </div>
            <button
              type="button"
              aria-label="关闭问题列表"
              className="grid size-8 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"
              onClick={() => dialog.current?.close()}
            >
              <X size={17} />
            </button>
          </div>
          {open && (
            <>
              <div className="flex max-h-[32dvh] shrink-0 flex-wrap items-center justify-between gap-2 overflow-auto px-4 py-3 sm:px-6 sm:py-4">
                <div
                  className="flex flex-wrap gap-1 sm:gap-1.5"
                  role="group"
                  aria-label="问题类型"
                >
                  {(["all", ...kinds] as const).map((k) => (
                    <button
                      type="button"
                      key={k}
                      aria-pressed={k === kind}
                      onClick={() => setKind(k)}
                      className={
                        button +
                        " min-h-8! gap-1! px-2! font-medium text-slate-600 aria-pressed:border-sky-500 aria-pressed:bg-sky-50 aria-pressed:font-bold aria-pressed:text-sky-800"
                      }
                    >
                      {k === "all" ? "全部" : issueCategories[k]}
                      <span className="tabular-nums">
                        {k === "all"
                          ? matches.length
                          : matches.filter((i) => (i.field ?? "other") === k)
                              .length}
                      </span>
                    </button>
                  ))}
                </div>
                <label className="flex min-h-9 w-full items-center gap-2 rounded-lg border border-slate-200 px-2.5 text-slate-500 focus-within:ring-2 focus-within:ring-sky-700 sm:w-64">
                  <Search aria-hidden size={15} />
                  <input
                    type="search"
                    className="min-w-0 flex-1 bg-transparent text-slate-900 outline-none"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜索课程、指标点或毕业要求"
                    aria-label="搜索核对问题"
                  />
                </label>
              </div>
              <div className="mx-4 min-h-16 overflow-auto overscroll-contain rounded-xl border border-slate-200 sm:mx-6">
                {shown.length ? (
                  <table className="block w-full table-fixed text-left text-xs leading-5 md:table md:text-[13px]">
                    <thead className="sticky top-0 z-10 hidden bg-slate-100 text-xs text-slate-600 md:table-header-group">
                      <tr>
                        {[
                          "毕业要求",
                          "指标点",
                          "支撑课程",
                          "问题说明",
                          "操作",
                        ].map((name, i) => (
                          <th
                            scope="col"
                            key={name}
                            className={
                              "px-3 py-3 font-semibold " +
                              [
                                "w-[20%]",
                                "w-[11%]",
                                "w-[22%]",
                                "",
                                "w-32 text-right",
                              ][i]
                            }
                          >
                            {name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="block divide-y divide-slate-200 md:table-row-group">
                      {shown.map((issue, i) => {
                        const ids = issue.relatedPoints?.length
                          ? issue.relatedPoints
                          : issue.pointId
                            ? [issue.pointId]
                            : [];
                        const requirements = [
                          ...new Set(
                            issue.requirement
                              ? [issue.requirement]
                              : ids.map((id) => Number(id.split("-")[0])),
                          ),
                        ];
                        const action = actionLabel(issue);
                        return (
                          <tr
                            key={i}
                            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 p-3 wrap-anywhere hover:bg-sky-50/50 md:table-row [&>td]:md:px-3 [&>td]:md:py-3.5"
                          >
                            <td className="font-semibold">
                              {requirements.length
                                ? requirements.map((n) => (
                                    <div key={n}>
                                      <span className="mr-1.5 text-xs font-normal text-slate-500">
                                        {String(n).padStart(2, "0")}
                                      </span>
                                      {plan.requirements[n - 1] ?? "毕业要求"}
                                    </div>
                                  ))
                                : "第 " + issue.step + " 步"}
                            </td>
                            <td className="text-slate-600">
                              {ids.length > 0 && (
                                <span className="md:hidden">指标点 </span>
                              )}
                              {ids.join("、") || "—"}
                            </td>
                            <td className="col-span-2 font-medium">
                              {issue.course ??
                                (issue.field === "weight"
                                  ? "本指标点全部课程"
                                  : "—")}
                              {issue.file && (
                                <span className="block text-xs text-slate-500">
                                  {issue.file}
                                </span>
                              )}
                            </td>
                            <td>
                              <span
                                className={
                                  "mb-1 inline-block rounded-md px-1.5 py-0.5 text-[11px] leading-4 font-semibold " +
                                  (issue.field === "mapping"
                                    ? "bg-sky-50 text-sky-800"
                                    : issue.field === "score"
                                      ? "bg-violet-50 text-violet-800"
                                      : "bg-amber-50 text-amber-900")
                                }
                              >
                                {issueCategories[issue.field ?? "other"]}
                              </span>
                              <div className="text-slate-700">
                                {issue.goalId && issue.goalId + " "}
                                {issue.message}
                              </div>
                            </td>
                            <td className="text-right">
                              <button
                                type="button"
                                className={button + " min-h-8 px-2"}
                                disabled={blocked(issue)}
                                aria-label={
                                  action + " " + issueLabel(issue, plan)
                                }
                                onClick={() => locate(issue)}
                              >
                                <Crosshair aria-hidden size={14} />
                                {action}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : (
                  <div className="p-5 text-center text-slate-600">
                    没有符合条件的问题。
                    <button
                      type="button"
                      className="ml-2 font-semibold text-sky-700"
                      onClick={() => {
                        setQuery("");
                        setKind("all");
                      }}
                    >
                      清空筛选
                    </button>
                  </div>
                )}
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 px-4 py-3 sm:px-6">
                <span role="status" className="mr-auto text-slate-600">
                  显示 {shown.length} / {issues.length} 项
                </span>
                <button
                  type="button"
                  className={button}
                  onClick={() => dialog.current?.close()}
                >
                  关闭
                </button>
                <button
                  type="button"
                  className={
                    button +
                    " border-sky-700! bg-sky-700! text-white! hover:bg-sky-800!"
                  }
                  disabled={!first}
                  onClick={() => first && locate(first)}
                >
                  处理首项
                  <ArrowRight aria-hidden size={14} />
                </button>
              </div>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
