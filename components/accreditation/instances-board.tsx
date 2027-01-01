"use client";
import { batchReview } from "@/services/accreditation/batch-review";
import { ReviewBadge } from "./batch-review-dialog";
import { CourseResults } from "./course-results";
import { courseSnapshotRows } from "@/services/accreditation/course-snapshot";
import type { Report } from "@/services/accreditation/calculation.mjs";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import {
  awaitingPlan,
  newestFirst,
  resumeEvaluationStep,
  isEvaluationReadOnly,
} from "@/services/accreditation/evaluation-cycles";
import { archivePaused } from "@/services/accreditation/attainment-review";
import {
  ArrowRight,
  ChartNoAxesCombined,
  Download,
  Eye,
  FileText,
  History,
  SquarePen,
  Upload,
} from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
import { evaluate } from "@/services/accreditation/calculation.mjs";
import {
  courseProgress,
  previewMinimum,
  resolveCyclePlan,
} from "@/services/accreditation/helpers";
import type { Cycle, State, Plan } from "@/services/accreditation/schemas";

const stepNames = [
  "上传培养方案",
  "上传教学大纲",
  "上传课程质量报告",
  "评价数据核对",
  "达成预览与送审",
];
function latestActivity(c: Cycle) {
  const dates = [
    c.updatedAt,
    c.archivedAt,
    c.snapshot?.publishedAt,
    c.attainment?.acceptedAt,
    c.attainment?.submittedAt,
    ...Object.values(c.submitted),
    ...(c.plan?.courses.map((course) => course.syllabusUploadedAt) ?? []),
  ];
  const last = Math.max(0, ...dates.map((d) => (d ? Date.parse(d) || 0 : 0)));
  return last
    ? new Date(last).toLocaleString("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : "—";
}

const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 disabled:opacity-40";
const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:opacity-40";

const actionButton =
  "inline-flex h-9 min-w-0 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400";
const actionIcon = "hidden size-3.5 shrink-0 sm:max-md:block xl:block";

export function InstancesBoard({
  state,
  onNavigateReport,
  onReview,
  busy,
  onNavigateCourses,
  onNavigateOverview,
  onEvaluation,
  onImportHistoricalCycle,
}: {
  state: State;
  onNavigateReport: (cycleId: string) => void;
  onReview: (cycle: Cycle) => void;
  busy: boolean;
  onNavigateCourses: (cycleId: string) => void;
  onNavigateOverview: (cycleId: string) => void;
  onEvaluation?: (cycle: Cycle, history?: boolean) => void;
  onImportHistoricalCycle?: (payload: {
    name: string;
    planVersion?: string;
    sourceDocument?: string;
    archivedDate?: string;
    requirements: Array<{ id: number; name: string; value: number }>;
    reason: string;
  }) => Promise<boolean>;
}) {
  const [detailId, setDetailId] = useState<string>();
  const [histOpen, setHistOpen] = useState(false);
  const [histName, setHistName] = useState("2023级");
  const [histVersion, setHistVersion] = useState("2023版");
  const [histDate, setHistDate] = useState("2023-07-15");
  const [histSourceDoc, setHistSourceDoc] = useState("");
  const [histError, setHistError] = useState("");
  const [histValues, setHistValues] = useState<Record<number, string>>(() =>
    Object.fromEntries(state.requirements.map((_, i) => [i + 1, "0.6800"])),
  );

  function handleDownloadHistTemplate() {
    const rows = [
      ["毕业要求编号", "毕业要求名称", "当年达成度(0~1)"],
      ...state.requirements.map((req, idx) => [
        String(idx + 1),
        req.split(/[：:]/)[0],
        "0.6800",
      ]),
    ];
    const csv = rows
      .map((r) =>
        r.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(","),
      )
      .join("\r\n");
    const url = URL.createObjectURL(
      new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `${state.name}-历史届次达成度补录模板.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleHistCsvUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setHistSourceDoc(file.name);
    setHistError("");
    if (/\.csv$/i.test(file.name)) {
      const text = (await file.text()).replace(/^\uFEFF/, "");
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      const nextVals: Record<number, string> = { ...histValues };
      let matched = 0;
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i]
          .split(",")
          .map((c) => c.trim().replace(/^"|"$/g, ""));
        const idNum = Number(cols[0]?.replace(/[^\d]/g, ""));
        const rawScore = cols[2] ?? cols[1] ?? "";
        const num = Number(rawScore.replace("%", ""));
        if (
          idNum >= 1 &&
          idNum <= state.requirements.length &&
          Number.isFinite(num)
        ) {
          const normalized = num > 1 ? num / 100 : num;
          if (normalized >= 0 && normalized <= 1) {
            nextVals[idNum] = normalized.toFixed(4);
            matched++;
          }
        }
      }
      setHistValues(nextVals);
      if (matched === 0) {
        setHistError(
          "未在 CSV 中识别到有效达成度列，可直接在下方手动核对填写。",
        );
      }
    }
  }

  const summaries = useMemo(() => {
    return [...state.cycles].sort(newestFirst).map((c) => {
      const cyclePlan = c.snapshot?.plan ?? resolveCyclePlan(state, c);
      const blank = awaitingPlan(cyclePlan) && c.phase !== "历史补录";
      const submittedCount = blank ? 0 : courseProgress(cyclePlan, c).received;
      const pct = cyclePlan.courses.length
        ? Math.round((submittedCount / cyclePlan.courses.length) * 100)
        : 0;
      let rep = c.archivedReport;
      if (!rep) {
        try {
          rep = evaluate(state, c.id);
        } catch {
          rep = undefined;
        }
      }
      const passReqs = rep
        ? rep.requirements.filter(
            (r) => r.value !== null && r.value >= cyclePlan.threshold,
          ).length
        : 0;
      const minVal = rep ? previewMinimum(rep) : null;
      const boundVersion =
        c.plan?.version ||
        c.planVersion ||
        (c.sourceVersions &&
        typeof c.sourceVersions === "object" &&
        "planVersion" in c.sourceVersions &&
        typeof (c.sourceVersions as { planVersion?: unknown }).planVersion ===
          "string"
          ? (c.sourceVersions as { planVersion: string }).planVersion
          : state.version);
      return {
        cycle: c,
        cyclePlan,
        submittedCount,
        blank,
        totalCourses: blank ? 0 : cyclePlan.courses.length,
        totalPoints: blank ? 0 : cyclePlan.points.length,
        totalReqs: blank
          ? 0
          : (rep?.requirements.length ?? cyclePlan.requirements.length),
        boundVersion,
        pct,
        rep,
        passReqs,
        minVal,
      };
    });
  }, [state]);

  const focused = summaries.find((s) => s.cycle.id === detailId);
  const comparable = summaries.filter((s) => s.minVal !== null);
  function navigateFromDetails(
    id: string,
    navigate: (cycleId: string) => void,
  ) {
    setDetailId(undefined);
    navigate(id);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-semibold text-slate-700">
          {state.name} · 历届评价总览（共 {state.cycles.length} 届）
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {onImportHistoricalCycle && (
            <button
              type="button"
              className={btn}
              onClick={() => {
                setHistError("");
                setHistOpen(true);
              }}
            >
              <History className="size-3.5 text-sky-700" />
              补录历史归档届次
            </button>
          )}
          {comparable.length > 1 && (
            <button
              type="button"
              className={btn}
              disabled={busy}
              onClick={() => onNavigateReport(comparable[0].cycle.id)}
            >
              <ChartNoAxesCombined className="size-4" />
              对比历届结果
            </button>
          )}
        </div>
      </div>
      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table
            aria-label="历届评价总览"
            className="block w-full text-left text-xs whitespace-nowrap md:table"
          >
            <thead className="hidden border-b border-slate-200 bg-slate-50 text-slate-500 md:table-header-group">
              <tr>
                {[
                  "评价届次",
                  "培养方案",
                  "当前进度",
                  "课程归集",
                  "最低达成度",
                  "达标项",
                ].map((label) => (
                  <th key={label} className="px-3 py-3 font-semibold">
                    {label}
                  </th>
                ))}
                <th
                  scope="col"
                  className="w-px px-3 py-3 text-center font-semibold"
                >
                  操作
                </th>
              </tr>
            </thead>
            <tbody className="block divide-y divide-slate-100 md:table-row-group">
              {summaries.map(
                ({
                  cycle,
                  submittedCount,
                  totalCourses,
                  totalPoints,
                  totalReqs,
                  boundVersion,
                  blank,
                  pct,
                  passReqs,
                  rep,
                  minVal,
                }) => {
                  const historical = cycle.phase === "历史补录";
                  const readOnly = isEvaluationReadOnly(cycle);
                  const step = resumeEvaluationStep(state, cycle);
                  const updated = latestActivity(cycle);
                  const detailHint = blank
                    ? "上传培养方案后可查看课程快照"
                    : historical
                      ? "历史补录仅包含汇总结果"
                      : "查看课程快照";
                  return (
                    <tr
                      key={cycle.id}
                      className={
                        "grid grid-cols-2 items-center gap-3 p-4 md:table-row md:p-0 " +
                        (detailId === cycle.id
                          ? "bg-sky-50/60"
                          : "hover:bg-slate-50/60")
                      }
                    >
                      <td className="md:px-3 md:py-4">
                        <strong className="text-sm text-slate-900">
                          {cycle.name}
                        </strong>
                        {updated !== "—" && (
                          <div
                            className="mt-1 text-[11px] text-slate-500 tabular-nums"
                            title="最近更新"
                          >
                            {updated}
                          </div>
                        )}
                      </td>
                      <td className="text-slate-700 md:px-3 md:py-4">
                        {blank ? "待上传" : boundVersion}
                        {!blank && !historical && (
                          <div className="mt-1 text-[11px] text-slate-500">
                            {totalReqs} 项要求 · {totalPoints} 个指标点
                          </div>
                        )}
                      </td>
                      <td className="md:px-3 md:py-4">
                        <ReviewBadge
                          review={batchReview(state, cycle)}
                          onOpen={() => onReview(cycle)}
                          compact
                        />
                        {!readOnly && (
                          <div className="mt-1 text-[11px] text-slate-500">
                            {stepNames[step - 1]}
                          </div>
                        )}
                      </td>
                      <td className="text-slate-600 tabular-nums md:px-3 md:py-4">
                        <span className="block text-slate-500 md:hidden">
                          课程归集
                        </span>
                        {historical
                          ? "仅汇总"
                          : blank
                            ? "—"
                            : submittedCount + " / " + totalCourses + " 门"}
                        {!historical && !blank && (
                          <div className="mt-1.5 h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-sky-600"
                              style={{ width: pct + "%" }}
                            />
                          </div>
                        )}
                      </td>
                      <td className="tabular-nums md:px-3 md:py-4">
                        <span className="block text-slate-500 md:hidden">
                          最低达成度
                        </span>
                        {minVal === null ? (
                          "待完成"
                        ) : (
                          <>
                            <strong>{minVal.toFixed(4)}</strong>
                            {rep?.minimum == null && (
                              <span className="ml-1 text-[11px] text-slate-500">
                                试算
                              </span>
                            )}
                          </>
                        )}
                      </td>
                      <td className="tabular-nums md:px-3 md:py-4">
                        <span className="block text-slate-500 md:hidden">
                          达标项
                        </span>
                        {totalReqs ? passReqs + " / " + totalReqs : "—"}
                      </td>
                      <td className="col-span-2 min-w-0 md:px-3 md:py-4">
                        <div
                          role="group"
                          aria-label={cycle.name + "操作"}
                          className="grid auto-cols-fr grid-flow-col gap-1.5 md:w-max md:auto-cols-[5.5rem] xl:auto-cols-[7rem] xl:gap-2"
                        >
                          <button
                            type="button"
                            disabled={busy || historical || blank}
                            aria-haspopup="dialog"
                            onClick={() => setDetailId(cycle.id)}
                            title={detailHint}
                            className={
                              actionButton +
                              " border-slate-200 bg-white text-slate-700 enabled:hover:border-sky-300 enabled:hover:text-sky-700"
                            }
                          >
                            <Eye aria-hidden className={actionIcon} />
                            查看详情
                          </button>
                          {onEvaluation && (
                            <button
                              type="button"
                              disabled={busy || historical}
                              aria-haspopup={readOnly ? "dialog" : undefined}
                              onClick={() => onEvaluation(cycle, readOnly)}
                              title={
                                historical ? "历史补录没有审核记录" : undefined
                              }
                              className={
                                actionButton +
                                " border-sky-200 bg-sky-50 text-sky-700 enabled:hover:border-sky-300 enabled:hover:bg-sky-100"
                              }
                            >
                              {readOnly ? (
                                <History aria-hidden className={actionIcon} />
                              ) : (
                                <SquarePen aria-hidden className={actionIcon} />
                              )}
                              {readOnly
                                ? "审核记录"
                                : cycle.phase === "已退回"
                                  ? "继续补正"
                                  : "继续评价"}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy || blank}
                            onClick={() => onNavigateReport(cycle.id)}
                            title={
                              blank ? "上传培养方案后可查看评价报告" : undefined
                            }
                            className={
                              actionButton +
                              " border-transparent bg-sky-700 text-white enabled:hover:bg-sky-800"
                            }
                          >
                            <FileText aria-hidden className={actionIcon} />
                            查看评价报告
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                },
              )}
            </tbody>
          </table>
        </div>
      </section>
      {focused && !focused.blank && focused.cycle.phase !== "历史补录" && (
        <CourseSnapshotModal
          key={focused.cycle.id}
          cycle={focused.cycle}
          cyclePlan={focused.cyclePlan}
          report={focused.rep}
          major={state.name}
          description={`最低达成度 ${focused.minVal?.toFixed(4) ?? "待完成"} · 达标 ${focused.passReqs}/${focused.totalReqs} 项 · 课程已报送 ${focused.submittedCount}/${focused.totalCourses} 门`}
          onClose={() => setDetailId(undefined)}
          footer={
            <div className="flex w-full flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                className={btn + " grow sm:grow-0"}
                disabled={busy}
                onClick={() =>
                  navigateFromDetails(focused.cycle.id, onNavigateCourses)
                }
              >
                <span className="hidden sm:inline">进入课程目标达成数据</span>
                <span className="sm:hidden">课程数据</span>
                <ArrowRight className="hidden size-3.5 sm:block" />
              </button>
              <button
                type="button"
                className={btn + " grow sm:grow-0"}
                disabled={busy}
                onClick={() =>
                  navigateFromDetails(focused.cycle.id, onNavigateOverview)
                }
              >
                <span className="hidden sm:inline">查看该届毕业要求达成度</span>
                <span className="sm:hidden">毕业要求达成度</span>
                <ArrowRight className="hidden size-3.5 sm:block" />
              </button>
              <button
                type="button"
                className={primaryBtn + " grow sm:grow-0"}
                disabled={busy}
                onClick={() =>
                  navigateFromDetails(focused.cycle.id, onNavigateReport)
                }
              >
                <FileText aria-hidden className="size-3.5" />
                查看评价报告
              </button>
            </div>
          }
        />
      )}

      {/* 补录历史归档届次弹窗（统一 AdminModal） */}
      <AdminModal
        open={histOpen}
        onClose={() => setHistOpen(false)}
        busy={busy}
        size="xl"
        badge={
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
            <History className="size-3" />
            历史归档快照直录
          </span>
        }
        title={`补录「${state.name}」历史归档届次`}
        description="上传往年培养方案或达成度 CSV，也可以直接填写当年的毕业要求达成度。保存后冻结为历史归档快照，可在「历届对比与持续改进」中查看。"
        footer={
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => setHistOpen(false)}
              className={btn}
            >
              取消
            </button>
            <button
              type="button"
              disabled={
                busy ||
                !histName.trim() ||
                archivePaused({ name: histName, id: "" })
              }
              onClick={async () => {
                if (!onImportHistoricalCycle) return;
                setHistError("");
                const reqs: Array<{ id: number; name: string; value: number }> =
                  [];
                for (let i = 0; i < state.requirements.length; i++) {
                  const id = i + 1;
                  const raw = Number(histValues[id]);
                  if (!Number.isFinite(raw) || raw < 0 || raw > 1) {
                    setHistError(
                      `毕业要求 GR${id} 的达成度须在 0.0000 至 1.0000 之间`,
                    );
                    return;
                  }
                  reqs.push({
                    id,
                    name: state.requirements[i],
                    value: Number(raw.toFixed(4)),
                  });
                }
                const ok = await onImportHistoricalCycle({
                  name: histName.trim(),
                  planVersion: histVersion.trim() || undefined,
                  sourceDocument: histSourceDoc.trim() || undefined,
                  archivedDate: histDate || undefined,
                  requirements: reqs,
                  reason: `补录历史归档届次：${histName.trim()}（${histVersion.trim() || "往年版本"}）`,
                });
                if (ok) setHistOpen(false);
              }}
              className={primaryBtn}
            >
              {busy ? "正在保存…" : "保存并冻结为历史归档"}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {archivePaused({ name: histName, id: "" }) && (
            <p className="text-xs font-medium text-amber-700">
              2024、2025 级暂不归档，请保留原评价数据。
            </p>
          )}
          {histError && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {histError}
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                历史届次名称
              </label>
              <input
                type="text"
                value={histName}
                onChange={(e) => setHistName(e.target.value)}
                placeholder="例如：2023级"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                对应培养方案版本
              </label>
              <input
                type="text"
                value={histVersion}
                onChange={(e) => setHistVersion(e.target.value)}
                placeholder="例如：2023版"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                历史归档日期
              </label>
              <input
                type="date"
                value={histDate}
                onChange={(e) => setHistDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-sky-200 bg-sky-50/50 px-4 py-3 text-xs">
            <div className="text-slate-600">
              <strong className="text-slate-800">可选上传往年文件：</strong>
              上传 CSV 可自动回填下方 11 项数值，或上传往年 PDF/Word
              方案作为归档来源凭证。
              {histSourceDoc && (
                <span className="ml-2 font-semibold text-emerald-700">
                  已选：{histSourceDoc}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadHistTemplate}
                className={btn}
              >
                <Download className="size-3.5" />
                下载 CSV 模板
              </button>
              <label className={btn + " cursor-pointer"}>
                <Upload className="size-3.5" />
                上传往年 CSV / 方案
                <input
                  type="file"
                  accept=".csv,.pdf,.doc,.docx"
                  hidden
                  onChange={(e) => void handleHistCsvUpload(e)}
                />
              </label>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-700">
                当年 {state.requirements.length} 项毕业要求达成度快照（0.0000 ~
                1.0000）
              </span>
              <span className="text-slate-400">
                达标阈值 {state.threshold.toFixed(2)}
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {state.requirements.map((req, idx) => {
                const id = idx + 1;
                const valNum = Number(histValues[id]);
                const warn =
                  Number.isFinite(valNum) && valNum < state.threshold;
                return (
                  <div
                    key={id}
                    className={
                      "flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs " +
                      (warn
                        ? "border-orange-200 bg-orange-50/40"
                        : "border-slate-200 bg-white")
                    }
                  >
                    <span
                      className="truncate font-semibold text-slate-800"
                      title={req}
                    >
                      GR{id}. {req.split(/[：:]/)[0]}
                    </span>
                    <input
                      type="number"
                      step="0.0001"
                      min="0"
                      max="1"
                      value={histValues[id] ?? ""}
                      onChange={(e) =>
                        setHistValues((prev) => ({
                          ...prev,
                          [id]: e.target.value,
                        }))
                      }
                      className="w-24 shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right font-mono font-bold text-slate-900 outline-none focus:border-sky-500"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </AdminModal>
    </div>
  );
}

function CourseSnapshotModal({
  cycle,
  cyclePlan,
  report,
  major,
  description,
  onClose,
  footer,
}: {
  cycle: Cycle;
  cyclePlan: Plan;
  report?: Report;
  major: string;
  description: string;
  onClose: () => void;
  footer: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const trigger = document.activeElement;
    const dialog = panel.current?.closest<HTMLElement>('[role="dialog"]');
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    dialog?.querySelector("button")?.focus({ preventScroll: true });
    function handleTab(event: KeyboardEvent) {
      if (event.key !== "Tab" || !dialog) return;
      const controls = dialog.querySelectorAll<HTMLElement>(
        "button:enabled,input:enabled,[tabindex='0']",
      );
      const first = controls[0],
        last = controls[controls.length - 1];
      if (
        event.shiftKey
          ? document.activeElement === first
          : document.activeElement === last
      ) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
    dialog?.addEventListener("keydown", handleTab);
    return () => {
      dialog?.removeEventListener("keydown", handleTab);
      root.style.overflow = overflow;
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true });
    };
  }, []);
  const rows = useMemo(
    () =>
      courseSnapshotRows(cyclePlan, cycle).sort(
        (a, b) => Number(b.submitted) - Number(a.submitted),
      ),
    [cycle, cyclePlan],
  );

  return (
    <AdminModal
      open
      size="2xl"
      title={cycle.name + " · " + major + " 评价快照"}
      description={description}
      onClose={onClose}
      footer={footer}
    >
      <div ref={panel}>
        <CourseResults
          plan={cyclePlan}
          rows={rows}
          cycleId={cycle.id}
          report={report}
          published={Boolean(
            cycle.snapshot ||
            cycle.archivedReport ||
            cycle.phase === "已发布" ||
            cycle.locked,
          )}
        />
      </div>
    </AdminModal>
  );
}
