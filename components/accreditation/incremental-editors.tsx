"use client";

import { ObjectiveLink } from "./objective-detail";
import { useEffect, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";
import {
  CheckCircle2,
  FileUp,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { reportObjectivesSchema, type Cycle, type Plan } from "@/services/accreditation/schemas";

const field =
  "min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100";
const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-40";
const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-700 bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-40";

const MODAL_BAR_COLORS = [
  "bg-sky-600",
  "bg-indigo-500",
  "bg-emerald-500",
  "bg-amber-500",
  "bg-cyan-500",
  "bg-violet-500",
];

export function IncrementalPointEditor({
  point,
  disabled,
  busy,
  onSavePoint,
}: {
  point: Plan["points"][number];
  disabled: boolean;
  busy: boolean;
  onSavePoint: (
    pointId: string,
    supports: Array<{ course: string; weight: number }>,
    reason: string,
  ) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [draftSupports, setDraftSupports] = useState(() =>
    point.supports.map((s) => ({
      course: s.course,
      weight: s.weight,
      originalWeight: s.originalWeight ?? s.weight,
    })),
  );
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy]);

  const sum = draftSupports.reduce((acc, s) => acc + s.weight, 0);
  const valid = Math.abs(sum - 1) <= 1e-6;

  function applyEqualInitialWeights() {
    const count = draftSupports.length;
    if (count === 0) return;
    const base = Math.floor(100 / count) / 100;
    const remainder = Number((1 - base * count).toFixed(2));
    setDraftSupports((prev) =>
      prev.map((s, idx) => ({
        ...s,
        weight: Number((idx === 0 ? base + remainder : base).toFixed(2)),
      })),
    );
    setReason((prev) =>
      prev.trim()
        ? prev
        : "原文档未注明定量支撑权重，先按支撑课程均分初值并人工核定",
    );
  }

  const modal =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            className="ai-backdrop-fade fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
            onClick={(e) => {
              if (e.target === e.currentTarget && !busy) setOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`单独修订观测点 ${point.id} 权重`}
              className="wizard-panel-enter flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            >
              {/* 弹窗头 */}
              <header className="flex items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/80 px-5 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-sky-100 px-2 py-0.5 font-mono text-xs font-extrabold text-sky-900">
                      观测点 {point.id}
                    </span>
                    <span
                      className={
                        "rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums " +
                        (valid
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-rose-100 text-rose-800")
                      }
                    >
                      权重合计 {Number(sum.toPrecision(12))}{" "}
                      {valid ? "✓" : "≠ 1.00"}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-sm font-bold text-slate-900">
                    局部微调支撑课程权重
                  </h3>
                  <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-slate-500">
                    {point.description}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  aria-label="关闭弹窗"
                  onClick={() => setOpen(false)}
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                >
                  <X className="size-4" />
                </button>
              </header>

              {/* 弹窗正文 */}
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
                {/* 实时权重比例条预览 */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-slate-500">
                    <span>实时权重分布预览</span>
                    <span className="tabular-nums">
                      共 {draftSupports.length} 门支撑课程
                    </span>
                  </div>
                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    {draftSupports.map((s, idx) => (
                      <div
                        key={s.course}
                        className={
                          MODAL_BAR_COLORS[idx % MODAL_BAR_COLORS.length] +
                          " h-full border-r border-white/70 transition-[width] duration-200 last:border-r-0"
                        }
                        style={{
                          width: `${Math.max(0, Math.min(100, Math.round(s.weight * 100)))}%`,
                        }}
                      />
                    ))}
                  </div>
                </div>

                {/* 支撑课程权重输入列表 */}
                <div className="space-y-2">
                  {draftSupports.map((s, idx) => {
                    const changed =
                      Math.abs(s.weight - s.originalWeight) > 1e-6;
                    return (
                      <div
                        key={s.course}
                        className={
                          "flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition " +
                          (changed
                            ? "border-amber-300 bg-amber-50/40"
                            : "border-slate-200 bg-white")
                        }
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={
                              "size-2.5 shrink-0 rounded-full " +
                              MODAL_BAR_COLORS[idx % MODAL_BAR_COLORS.length]
                            }
                          />
                          <div className="min-w-0">
                            <p
                              className="truncate text-xs font-semibold text-slate-800"
                              title={s.course}
                            >
                              {s.course}
                            </p>
                            <p className="text-[11px] text-slate-400 tabular-nums">
                              原始权重 {s.originalWeight.toFixed(2)}
                              {changed ? " · 已修改" : ""}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="w-10 text-right text-xs font-bold text-sky-700 tabular-nums">
                            {Math.round(s.weight * 100)}%
                          </span>
                          <input
                            type="number"
                            step="0.05"
                            min="0"
                            max="1"
                            className={field + " w-20 text-right tabular-nums"}
                            value={s.weight}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setDraftSupports((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        weight: Number.isFinite(val) ? val : 0,
                                      }
                                    : item,
                                ),
                              );
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* 修订依据（选填） */}
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    本次局部权重修订依据（选填）
                  </label>
                  <textarea
                    rows={2}
                    className={field + " w-full resize-none"}
                    placeholder="选填：如核对 2026 版培养方案附表 1 原件，修正权重合计至 1.00（留空将自动记录默认说明）"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </div>
              </div>

              {/* 弹窗底栏 */}
              <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-5 py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    className={btn}
                    onClick={() =>
                      setDraftSupports((prev) =>
                        prev.map((s) => ({ ...s, weight: s.originalWeight })),
                      )
                    }
                  >
                    <RotateCcw className="size-3.5" />
                    还原原始值
                  </button>
                  {!valid && draftSupports.length > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-40"
                      onClick={applyEqualInitialWeights}
                      title="当原文档缺少支撑权重时，可先一键均分至合计 1.00 再按实际微调"
                    >
                      <Sparkles className="size-3.5" />
                      均分初值(1.00)
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    className={btn}
                    onClick={() => setOpen(false)}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={busy || !valid}
                    className={primaryBtn}
                    onClick={async () => {
                      const ok = await onSavePoint(
                        point.id,
                        draftSupports.map((s) => ({
                          course: s.course,
                          weight: s.weight,
                        })),
                        reason.trim() || "局部微调观测点支撑课程权重",
                      );
                      if (ok) setOpen(false);
                    }}
                  >
                    <Save className="size-3.5" />
                    单独保存本观测点
                  </button>
                </div>
              </footer>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setDraftSupports(
            point.supports.map((s) => ({
              course: s.course,
              weight: s.weight,
              originalWeight: s.originalWeight ?? s.weight,
            })),
          );
          setReason("");
          setOpen(true);
        }}
        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50/70 px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-sky-800 transition hover:bg-sky-100 disabled:opacity-40"
      >
        <SlidersHorizontal className="size-3" />
        局部微调权重
      </button>
      {modal}
    </>
  );
}

interface ObjRow {
  id: string;
  name: string;
  alpha: number;
  score: number;
}

export function CourseReportObjPanel({
  course,
  state,
  cycle,
  disabled,
  busy,
  compact = false,
  staging = false,
  initialObjectives,
  onSaveCourseObj,
}: {
  course: Plan["courses"][number];
  state: Plan;
  cycle: Cycle;
  disabled: boolean;
  busy: boolean;
  compact?: boolean;
  staging?: boolean;
  initialObjectives?: ObjRow[];
  onSaveCourseObj: (
    courseName: string,
    objectives: ObjRow[],
    reason: string,
  ) => Promise<boolean>;
}) {
  const affectedPoints = state.points
    .filter((p) => p.supports.some((s) => s.course === course.name))
    .map((p) => p.id);

  const targets = initialObjectives?.length ? initialObjectives : course.goals;
  const fixedGoals = compact && targets.length > 0;
  const initialRows = (): ObjRow[] => {
    if (initialObjectives?.length) return initialObjectives;
    const existingGoals = course.goals.length
      ? course.goals
      : [{ id: "OBJ-1", name: "课程目标 1" }];
    return existingGoals.map((g) => ({
      id: g.id,
      name: g.name,
      alpha: 0,
      score: cycle.scores[course.name]?.[g.id] ?? NaN,
    }));
  };
  const [rows, setRows] = useState<ObjRow[]>(initialRows);
  const [parsing, setParsing] = useState(false);
  const [parseInfo, setParseInfo] = useState("");
  const [parseError, setParseError] = useState("");
  const [reason, setReason] = useState(
    `核对《${course.name}》课程教学质量报告 OBJ 达成度`,
  );

  async function handleFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setParsing(true);
    setParseError("");
    setParseInfo("");
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("courseName", course.name);
      const response = await fetch(
        "/api/accreditation/ai/parse-course-report",
        {
          method: "POST",
          body: form,
        },
      );
      const payload = (await response.json()) as {
        success?: boolean;
        error?: string;
        data?: {
          usedAI: boolean;
          summary: string;
          objectives: ObjRow[];
        };
      };
      if (!response.ok || !payload.success || !payload.data) {
        throw new Error(payload.error || "课程质量报告解析失败");
      }
      const incoming = payload.data.objectives;
      if (
        fixedGoals &&
        (incoming.length !== targets.length ||
          !targets.every((g) => incoming.some((o) => o.id === g.id)))
      ) {
        throw new Error(
          "报告目标编号与已录入课程不一致，请在第三步主上传区重新上传并核对大纲。",
        );
      }
      setRows(
        fixedGoals
          ? targets.map((g) => ({
              ...incoming.find((o) => o.id === g.id)!,
              name: g.name,
            }))
          : incoming,
      );
      setReason(
        `${payload.data.usedAI ? "AI解析" : "规则提取"}《${file.name}》并核对 OBJ 达成度`,
      );
      setParseInfo(
        compact
          ? `已提取 ${incoming.length} 个 OBJ 达成值，请核对。`
          : payload.data.summary,
      );
    } catch (e) {
      setParseError(e instanceof Error ? e.message : "解析失败，请重试");
    } finally {
      setParsing(false);
      event.target.value = "";
    }
  }

  const invalidGoals =
    !fixedGoals &&
    (new Set(rows.map((row) => row.id)).size !== rows.length ||
      !reportObjectivesSchema.safeParse(
        rows.map((row) => ({ ...row, score: 0 })),
      ).success);
  const invalidScore = rows.some(
    (row) => Number.isFinite(row.score) && (row.score < 0 || row.score > 1),
  );

  return (
    <section className="rounded-xl border border-sky-200/90 bg-sky-50/35 p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            {!compact && (
              <h3 className="text-base font-bold text-slate-900">
                {course.name} · 课程教学质量报告 AI 提取与单课增量保存
              </h3>
            )}
            {!compact && (
              <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800">
                关联观测点：{affectedPoints.join("、") || "暂无"}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            可填写 0 到 1 之间的 OBJ 达成值，或从单课报告提取。
          </p>
        </div>
        <label
          className={
            primaryBtn +
            (disabled || parsing || busy
              ? " cursor-not-allowed opacity-40"
              : " cursor-pointer")
          }
          title={
            disabled
              ? "当前批次已送审或冻结，暂不可重新上传"
              : "上传或替换本课程的 PDF/Word 质量报告"
          }
        >
          <FileUp className="size-3.5" />
          {parsing
            ? "AI 正在解析报告…"
            : cycle.submitted[course.name]
              ? "重新上传替换本课报告 (PDF/DOCX)"
              : "上传质量报告 (PDF/DOCX)"}
          <input
            type="file"
            accept=".pdf,.doc,.docx"
            hidden
            disabled={disabled || parsing || busy}
            onChange={handleFileUpload}
          />
        </label>
      </div>

      {parseInfo && (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
          <Sparkles className="size-3.5 shrink-0" />
          {parseInfo}
        </div>
      )}
      {parseError && (
        <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {parseError}
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="px-3 py-2 font-semibold">OBJ 编号</th>
              {!fixedGoals && (
                <th className="px-3 py-2 font-semibold">课程目标名称</th>
              )}
              <th className="px-3 py-2 font-semibold">OBJ 达成值</th>
              {!fixedGoals && (
                <th className="px-3 py-2 text-right font-semibold">操作</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row, idx) => (
              <tr key={idx}>
                <td className="px-3 py-2">
                  {fixedGoals ? (
                    <strong>{row.id}</strong>
                  ) : (
                    <input
                      className={field + " w-24 font-mono"}
                      aria-label={`目标 ${idx + 1} 编号`}
                      value={row.id}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, id: e.target.value } : r,
                          ),
                        )
                      }
                    />
                  )}
                  {!compact && (
                    <ObjectiveLink
                      course={course.name}
                      goal={row.id}
                      className="mt-1 block text-xs"
                      draft={
                        Number.isFinite(row.score) &&
                        row.score !== cycle.scores[course.name]?.[row.id]
                          ? { name: row.name, score: row.score }
                          : undefined
                      }
                    >
                      查看计算过程 ›
                    </ObjectiveLink>
                  )}
                </td>
                {!fixedGoals && (
                  <td className="px-3 py-2">
                    <input
                      className={field + " w-full min-w-40"}
                      aria-label={row.id + " 名称"}
                      value={row.name}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, name: e.target.value } : r,
                          ),
                        )
                      }
                    />
                  </td>
                )}
                <td
                  className="px-3 py-2"
                  id={compact ? "course-score-" + row.id : undefined}
                >
                  <input
                    type="number"
                    step="0.0001"
                    aria-label={row.id + " 达成值"}
                    disabled={disabled || parsing || busy}
                    min="0"
                    max="1"
                    className={field + " w-24 tabular-nums"}
                    value={Number.isFinite(row.score) ? row.score : ""}
                    onChange={(e) =>
                      setRows((prev) =>
                        prev.map((r, i) =>
                          i === idx
                            ? {
                                ...r,
                                score:
                                  e.target.value === ""
                                    ? NaN
                                    : Number(e.target.value),
                              }
                            : r,
                        ),
                      )
                    }
                  />
                </td>
                {!fixedGoals && (
                  <td className="px-3 py-2 text-right">
                    {rows.length > 1 && (
                      <button
                        type="button"
                        className="text-rose-600 hover:underline"
                        onClick={() =>
                          setRows((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        删除
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {(invalidGoals || invalidScore) && (
        <p role="alert" className="mt-2 text-xs text-rose-700">
          {invalidGoals
            ? "请填写有效且不重复的 OBJ 编号及目标名称。"
            : "达成值应在 0 到 1 之间。"}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        {!fixedGoals && (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={btn}
              disabled={rows.length >= 30 || disabled || busy || parsing}
              onClick={() =>
                setRows((prev) => [
                  ...prev,
                  {
                    id: `OBJ-${prev.length + 1}`,
                    name: `课程目标 ${prev.length + 1}`,
                    alpha: 0,
                    score: NaN,
                  },
                ])
              }
            >
              ＋ 添加 OBJ
            </button>
          </div>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!staging && (
            <input
              type="text"
              className={field + " w-64"}
              placeholder="填写报送/修订依据"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
          <button
            type="button"
            disabled={
              disabled ||
              busy ||
              parsing ||
              invalidGoals ||
              rows.some(
                (r) => !Number.isFinite(r.score) || r.score < 0 || r.score > 1,
              ) ||
              !reason.trim()
            }
            className={primaryBtn}
            onClick={() =>
              void onSaveCourseObj(course.name, rows, reason.trim())
            }
          >
            <CheckCircle2 className="size-3.5" />
            {staging
              ? "确认更改"
              : compact
                ? "保存并重新计算"
                : "单独保存本课程并增量重算"}
          </button>
        </div>
      </div>
    </section>
  );
}
