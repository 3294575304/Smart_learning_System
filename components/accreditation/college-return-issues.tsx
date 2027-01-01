"use client";
import { useState } from "react";
import { AdminModal } from "@/components/ui/admin-modal";
import type { State, ReturnIssue } from "@/services/accreditation/schemas";
import { stepLabels } from "@/services/accreditation/review-guidance";

export type Issue = ReturnIssue;
export type ReturnDraft = Omit<Issue, "step"> & { step?: Issue["step"] };
const field =
  "min-w-0 max-w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs text-slate-800";
export function CollegeReturnIssues({
  identity,
  state,
  initial,
  busy,
  onClose,
  onReturn,
}: {
  identity: string;
  state: State;
  initial: ReturnDraft[];
  busy: boolean;
  onClose: () => void;
  onReturn: (items: Issue[]) => Promise<boolean>;
}) {
  const [list, setList] = useState(initial);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const locked = busy || sending;
  function update(index: number, item: ReturnDraft) {
    setList((prev) => prev.map((v, j) => (index === j ? item : v)));
    setError("");
  }
  async function submit() {
    if (locked) return;
    const unassigned = list.findIndex((i) => !i.step);
    if (unassigned >= 0)
      return setError(
        "请为第 " + (unassigned + 1) + " 项选择实际需要补正的步骤。",
      );
    const items: Issue[] = list.map((i) => ({
      ...i,
      step: i.step!,
      reason: i.reason.trim(),
    }));
    const bad = items.findIndex(
      (i) =>
        i.reason.length < 2 ||
        ((i.step === 2 || i.step === 3) && !i.course) ||
        (i.step === 4 && !i.pointId),
    );
    if (bad >= 0)
      return setError(
        "第 " +
          (bad + 1) +
          " 项请选择对应课程或指标点，并填写至少 2 字的补正意见。",
      );
    if (
      new Set(
        items.map((i) =>
          JSON.stringify([i.step, i.course, i.pointId, i.reason]),
        ),
      ).size !== items.length
    )
      return setError("请合并重复的补正事项。");
    setSending(true);
    try {
      if (await onReturn(items)) onClose();
      else setError("退回未成功，已保留当前填写内容。请核对批次状态后重试。");
    } catch {
      setError("退回失败，请检查网络后重试。");
    } finally {
      setSending(false);
    }
  }
  return (
    <AdminModal
      title="退回达成度报告补正"
      placement="center"
      description={identity}
      open
      size="xl"
      busy={locked}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-500">
            确认后整份报告将退回专业端，保留送审版本和审核记录。
          </span>
          <button
            type="button"
            className={field}
            disabled={locked}
            onClick={onClose}
          >
            取消
          </button>
          <button
            type="button"
            className="rounded-lg bg-rose-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
            disabled={locked}
            onClick={() => void submit()}
          >
            {locked ? "处理中…" : "确认退回 " + list.length + " 项"}
          </button>
          {error && (
            <p role="alert" className="w-full text-rose-700">
              {error}
            </p>
          )}
        </div>
      }
    >
      <fieldset disabled={locked} className="space-y-3 text-xs text-slate-700">
        {list.map((item, index) => {
          const no = index + 1;
          const points = state.points;
          const courses = item.pointId
            ? (points
                .find((p) => p.id === item.pointId)
                ?.supports.map((s) => s.course) ?? [])
            : state.courses.map((c) => c.name);
          return (
            <div
              key={index}
              className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <strong>{no}.</strong>
                <select
                  aria-label={"问题步骤 " + no}
                  className={field}
                  value={item.step ?? ""}
                  onChange={(e) =>
                    update(index, {
                      step: e.target.value
                        ? (Number(e.target.value) as ReturnDraft["step"])
                        : undefined,
                      reason: item.reason,
                    })
                  }
                >
                  <option value="">请选择补正步骤</option>
                  {stepLabels.slice(1, 4).map((s, j) => (
                    <option key={s} value={j + 2}>
                      0{j + 2} {s}
                    </option>
                  ))}
                </select>
                {item.step === 4 && (
                  <select
                    aria-label={"指标点 " + no}
                    className={field}
                    value={item.pointId ?? ""}
                    onChange={(e) =>
                      update(index, {
                        ...item,
                        pointId: e.target.value || undefined,
                        course: undefined,
                      })
                    }
                  >
                    <option value="">请选择指标点</option>
                    {points.map((p) => (
                      <option key={p.id} value={p.id}>
                        指标点 {p.id}
                      </option>
                    ))}
                  </select>
                )}
                {(item.step === 2 || item.step === 3 || item.pointId) && (
                  <select
                    aria-label={"课程 " + no}
                    className={field}
                    value={item.course ?? ""}
                    onChange={(e) =>
                      update(index, {
                        ...item,
                        course: e.target.value || undefined,
                      })
                    }
                  >
                    <option value="">
                      {item.pointId ? "全部支撑课程" : "请选择课程"}
                    </option>
                    {courses.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                )}
                {list.length > 1 && (
                  <button
                    className="ml-auto text-rose-700"
                    type="button"
                    onClick={() => {
                      setList(list.filter((_, j) => index !== j));
                      setError("");
                    }}
                  >
                    移除
                  </button>
                )}
              </div>
              <textarea
                className={field + " w-full"}
                rows={2}
                maxLength={300}
                aria-label={"补正意见 " + no}
                placeholder="请说明需要补正的问题及要求（2–300 字）"
                value={item.reason}
                onChange={(e) =>
                  update(index, { ...item, reason: e.target.value })
                }
              />
            </div>
          );
        })}
        <button
          type="button"
          className={field + " disabled:opacity-50"}
          disabled={list.length >= 20}
          onClick={() => setList([...list, { reason: "" }])}
        >
          ＋ 新增问题（{list.length}/20）
        </button>
      </fieldset>
    </AdminModal>
  );
}
