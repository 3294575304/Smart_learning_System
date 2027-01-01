"use client";
import { useReportFigures } from "./report-figures";
import { createPortal } from "react-dom";
import { useState, useRef, useEffect, useImperativeHandle, type Ref } from "react";
import { EditorDialog } from "@/components/assignments/editor-dialog";
import { TaskProgressStrip } from "@/components/ui/task-progress-strip";
import type { ReportItem } from "./quality-report-workspace";
interface Narrative {
  gradeAnalysis: string;
  outcomeAnalysis: string;
  outcomeDetails: Array<{ code: string; analysis: string }>;
  studentEvaluation: string;
  courseSummary: string;
  improvementMeasures: string;
}

interface QualityAuditIssue {
  code: string;
  severity: "ERROR" | "WARNING" | "INFO";
  category: string;
  title: string;
  message: string;
  action: string;
}

interface QualityAudit {
  status: "READY" | "NEEDS_REVIEW" | "INCOMPLETE";
  counts: { errors: number; warnings: number; info: number };
  issues: QualityAuditIssue[];
}

const qualityAuditSeverity = {
  ERROR: { order: 0, label: "严重", color: "bg-red-50 text-red-700" },
  WARNING: { order: 1, label: "待完善", color: "bg-amber-50 text-amber-800" },
  INFO: { order: 2, label: "提示", color: "bg-sky-50 text-sky-800" },
} as const;

function narrativeValue(value: unknown): Narrative | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  const outcomeDetails = Array.isArray(item.outcomeDetails)
    ? item.outcomeDetails.flatMap((detail) => {
        if (!detail || typeof detail !== "object" || Array.isArray(detail))
          return [];
        const record = detail as Record<string, unknown>;
        return typeof record.code === "string" &&
          typeof record.analysis === "string"
          ? [{ code: record.code, analysis: record.analysis }]
          : [];
      })
    : [];
  for (const key of [
    "gradeAnalysis",
    "outcomeAnalysis",
    "studentEvaluation",
    "courseSummary",
    "improvementMeasures",
  ])
    if (typeof item[key] !== "string") return null;
  return {
    gradeAnalysis: item.gradeAnalysis as string,
    outcomeAnalysis: item.outcomeAnalysis as string,
    outcomeDetails,
    studentEvaluation: item.studentEvaluation as string,
    courseSummary: item.courseSummary as string,
    improvementMeasures: item.improvementMeasures as string,
  };
}

function qualityAuditValue(value: unknown): QualityAudit | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const audit = (value as Record<string, unknown>).qualityAudit;
  if (!audit || typeof audit !== "object" || Array.isArray(audit)) return null;
  const record = audit as Record<string, unknown>;
  if (
    !["READY", "NEEDS_REVIEW", "INCOMPLETE"].includes(String(record.status)) ||
    !Array.isArray(record.issues) ||
    !record.counts ||
    typeof record.counts !== "object"
  )
    return null;
  const counts = record.counts as Record<string, unknown>;
  const issues = record.issues.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const current = item as Record<string, unknown>;
    if (current.code === "ATTENDANCE_MISSING") return [];
    if (
      typeof current.code !== "string" ||
      !["ERROR", "WARNING", "INFO"].includes(String(current.severity)) ||
      typeof current.category !== "string" ||
      typeof current.title !== "string" ||
      typeof current.message !== "string" ||
      typeof current.action !== "string"
    )
      return [];
    return [current as unknown as QualityAuditIssue];
  });
  return {
    status: record.status as QualityAudit["status"],
    counts: {
      errors: Number(counts.errors) || 0,
      warnings: Number(counts.warnings) || 0,
      info: Number(counts.info) || 0,
    },
    issues,
  };
}

const button =
  "rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-[#0369a1] disabled:opacity-50";
const primary =
  "rounded-lg bg-[#0369a1] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#075985] disabled:opacity-50";
const backPill =
  "inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-[#0369a1] disabled:opacity-50";
const link =
  "text-xs font-semibold text-[#0369a1] hover:underline disabled:opacity-50";
const panel = "rounded-xl border border-slate-200 bg-white p-5 sm:p-7";
const row = "flex flex-wrap items-center gap-3";
const heading = "text-lg font-semibold text-slate-900";

export function ReviewEditor({
  courseId,
  report,
  onExit,
  onBack,
  stepGuard,
  reviewActions,
}: {
  stepGuard?: Ref<() => boolean>;
  onBack?: () => void;
  reviewActions?: HTMLDivElement | null;
  courseId: string | null;
  report: ReportItem;
  onExit: (approved: boolean) => Promise<void>;
}) {
  const initial = narrativeValue(report.narrativeSnapshotJson);
  const audit = qualityAuditValue(report.narrativeSnapshotJson);
  const issues = [...(audit?.issues ?? [])].sort(
    (a, b) =>
      qualityAuditSeverity[a.severity].order -
      qualityAuditSeverity[b.severity].order,
  );
  const serious = issues.filter((x) => x.severity === "ERROR");
  const [draft, setDraft] = useState(initial);
  const [reviewComment, setComment] = useState("");
  const [section, setSection] = useState(0);
  const [checked, setChecked] = useState<number[]>([]);
  const [mode, setMode] = useState<"edit" | "full" | "approved" | "reused">(
    "edit",
  );
  const [dialog, setDialog] = useState<
    "issues" | "notes" | "compare" | "leave" | null
  >(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const top = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const complete = mode === "approved" || mode === "reused";
  const dirty =
    !complete &&
    (!!reviewComment || JSON.stringify(initial) !== JSON.stringify(draft));
  useImperativeHandle(stepGuard, () => () => {
    if (busy || lock.current) return false;
    return !dirty || window.confirm("离开审核会丢失未定稿的修改及备注，确定离开吗？");
  }, [busy, dirty]);
  useEffect(() => {
    top.current?.focus({ preventScroll: true });
    top.current?.scrollIntoView?.({ block: "start" });
  }, [mode, section]);
  useEffect(() => {
    if (!dirty && !busy) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);
  const base = courseId
    ? `/api/teacher/courses/${courseId}/quality-reports/${report.id}`
    : `/api/teacher/quality-reports/standalone/${report.id}`;
  const charts = useReportFigures(
    base,
    !complete && Boolean(draft),
    draft?.outcomeDetails.map((item) => item.code) ?? [],
  );
  const title =
    (report.courseName || "教学质量报告") +
    " · v" +
    (report.classroomVersionNumber ?? report.versionNumber);
  const exit = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await onExit(complete);
    } catch {
      setError("记录刷新失败，请重试。");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };
  const goBack = () => {
    if (busy || lock.current) return;
    if (onBack) onBack();
    else void exit();
  };
  const backLabel = onBack ? "← 返回上一步" : "← 返回生成记录";
  if (!draft || !initial)
    return (
      <div className={panel}>
        初稿结构无效，请重新生成。{" "}
        <button type="button" className={backPill} onClick={goBack}>
          {backLabel}
        </button>
      </div>
    );
  const field = (
    key: Exclude<keyof Narrative, "outcomeDetails">,
    label: string,
  ) => ({
    label,
    value: draft[key],
    original: initial[key],
    update: (value: string) => setDraft({ ...draft, [key]: value }),
  });
  const sections = [
    field("gradeAnalysis", "成绩分析"),
    field("outcomeAnalysis", "课程目标总体分析"),
    ...draft.outcomeDetails.map((d, index) => ({
      label: "课程目标 " + d.code + " 分析",
      value: d.analysis,
      original: initial.outcomeDetails[index]?.analysis ?? "",
      update: (value: string) =>
        setDraft({
          ...draft,
          outcomeDetails: draft.outcomeDetails.map((item, j) =>
            j === index ? { ...item, analysis: value } : item,
          ),
        }),
    })),
    field("studentEvaluation", "学生评价概括"),
    field("courseSummary", "课程总结"),
    field("improvementMeasures", "持续改进措施"),
  ];
  const current = sections[section]!;
  const sectionLimit = (index: number) =>
    index === sections.length - 1 ? 18000 : 3000;
  const invalid = sections.findIndex(
    (s, i) => !s.value.trim() || s.value.trim().length > sectionLimit(i),
  );
  const targets = (issue: QualityAuditIssue) => {
    if (issue.category === "OUTCOME_ATTAINMENT") return [1];
    if (issue.category === "SURVEY") return [sections.length - 3];
    if (issue.category === "ATTENDANCE") return [sections.length - 2];
    if (
      issue.category === "ASSESSMENT" ||
      issue.code === "AI_NARRATIVE_FALLBACK"
    )
      return [0];
    return sections.flatMap((s, j) =>
      issue.message.includes(s.label) ? [j] : [],
    );
  };
  const related = issues.filter((x) => targets(x).includes(section));
  const stats = report.reviewStats;
  const change = (value: string) => {
    current.update(value);
    setChecked(checked.filter((n) => n !== section));
    setConsent(false);
    setError("");
  };
  const edit = (index: number) => {
    setSection(index);
    setMode("edit");
    setConsent(false);
    setDialog(null);
    setError("");
  };
  const full = () => {
    setMode("full");
    setConsent(false);
    setError("");
  };
  const next = () => {
    const verified = [...new Set([...checked, section])];
    setChecked(verified);
    const index = sections.findIndex(
      (_, j) => j > section && !verified.includes(j),
    );
    if (index >= 0) edit(index);
    else full();
  };
  const approve = async () => {
    if (lock.current || !consent || mode !== "full" || invalid >= 0) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(base + "/review", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, reviewComment }),
      });
      const result = (await response.json()) as {
        success: boolean;
        error?: string;
        data?: {
          report?: { id: string; reviewStatus: string };
          reused?: boolean;
        };
      };
      if (
        !response.ok ||
        !result.success ||
        result.data?.report?.id !== report.id ||
        result.data.report.reviewStatus !== "APPROVED"
      )
        throw new Error(
          result.error || "未确认定稿结果，请检查生成记录后重试。",
        );
      setMode(result.data.reused ? "reused" : "approved");
    } catch (reason) {
      setError(
        reason instanceof Error && !(reason instanceof SyntaxError)
          ? reason.message
          : "定稿请求失败，请检查生成记录后重试。",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const alerts = (
    <button
      type="button"
      className={button}
      onClick={() => setDialog("issues")}
    >
      审核提醒 · {issues.length}
    </button>
  );
  const notes = (
    <button type="button" className={button} onClick={() => setDialog("notes")}>
      审核备注{reviewComment.trim() ? " · 已填" : ""}
    </button>
  );
  const warning = serious.length > 0 && (
    <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
      {serious.map((x) => (
        <p key={x.code}>{x.title}</p>
      ))}
      <button
        type="button"
        className="inline-flex items-center rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-xs font-semibold text-amber-800 transition hover:bg-amber-50"
        onClick={() => setDialog("issues")}
      >
        查看处理建议
      </button>
    </div>
  );
  const back = (
    <button
      type="button"
      className={backPill}
      onClick={() => (dirty ? setDialog("leave") : goBack())}
    >
      {backLabel}
    </button>
  );
  const fail = error && (
    <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
      {error}
    </p>
  );
  return (
    <div
      ref={top}
      tabIndex={-1}
      className="min-w-0 scroll-mt-24 space-y-4 text-slate-800 outline-none"
    >
      {complete ? (
        <div className={panel + " space-y-5 text-center"}>
          <h2 className="text-xl font-semibold text-emerald-800" role="status">
            {mode === "reused" ? "此版本已有正式报告" : "全文审核已完成"}
          </h2>
          <p>{title}</p>
          <p>
            {mode === "reused"
              ? "此版本已定稿，本次修改未覆盖原有正式版。"
              : "全部 " +
                sections.length +
                " 节已确认，正式 Word 已生成。无需再逐节确认。"}
          </p>
          <div className={row + " justify-center"}>
            <a className={primary} href={base + "/download?artifact=docx"}>
              下载正式 DOCX
            </a>
            <button className={button} disabled={busy} onClick={exit}>
              完成并查看生成记录
            </button>
          </div>
          {fail}
        </div>
      ) : mode === "full" ? (
        <div className="mx-auto max-w-5xl space-y-4">
          <div className={row}>
            <button
              type="button"
              disabled={busy}
              className={backPill}
              onClick={() => edit(section)}
            >
              ← 返回分章审核
            </button>
            <strong>全文预览</strong>
            <span className="ml-auto text-sm">共 {sections.length} 节</span>
            <button
              className={primary}
              onClick={() => end.current?.scrollIntoView({ block: "center" })}
            >
              前往全文确认 ↓
            </button>
          </div>
          <article className={panel + " space-y-5 sm:px-12"}>
            <h2 className={heading + " text-center"}>{title}</h2>
            <p className="text-center text-sm text-slate-500">
              {charts.status}{" "}
              <a className={link} href={base + "/download?artifact=draft-docx"}>
                下载 AI 审核稿
              </a>
            </p>
            {sections.map((s, j) => (
              <section key={j} className="border-t border-slate-200 pt-5">
                <div className={row}>
                  <h3 className="font-semibold">
                    {j + 1}. {s.label}
                  </h3>
                  <button
                    disabled={busy}
                    className={link + " ml-auto"}
                    onClick={() => edit(j)}
                  >
                    编辑本节
                  </button>
                </div>
                {j !== sections.length - 1 && charts.render(j, s.label)}
                <p className="mt-3 leading-8 break-words whitespace-pre-wrap">
                  {s.value || "待填写"}
                </p>
                {j === sections.length - 1 && charts.render(j, s.label)}
              </section>
            ))}
            <div
              ref={end}
              className="scroll-mt-24 space-y-4 rounded-xl bg-sky-50 p-5"
            >
              <div className={row}>
                <h3 className={heading + " mr-auto"}>全文确认</h3>
                {alerts}
                {notes}
              </div>
              {warning}
              <p className="text-sm">
                本次确认覆盖全部 {sections.length}{" "}
                节，无需逐节确认。定稿后本版本不可修改，签字及审核意见栏保留给线下审核。
              </p>
              {invalid >= 0 && (
                <button
                  className="text-red-700 underline"
                  onClick={() => edit(invalid)}
                >
                  请补齐「{sections[invalid]?.label}」并控制在{" "}
                  {sectionLimit(invalid)} 字以内 →
                </button>
              )}
              <label className={row}>
                <input
                  className="size-4"
                  type="checkbox"
                  disabled={busy || invalid >= 0}
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                我已核对全文、统计数据及改进措施，确认按当前内容定稿。
              </label>
              {fail}
              <button
                className={primary}
                disabled={busy || !consent || invalid >= 0}
                onClick={approve}
              >
                {busy ? "正在生成正式版…" : "确认全文并生成正式 DOCX"}
              </button>
            </div>
            {busy ? (
              <TaskProgressStrip
                className="sl-fade-slide mt-3"
                hint="正在按模板排版并渲染正式教学质量分析报告 DOCX 文件…"
                label="正在生成正式 DOCX 报告…"
                tone="brand"
              />
            ) : null}
          </article>
        </div>
      ) : (
        <>
          {reviewActions ? createPortal(back, reviewActions) : back}
          <header className={row}>
            <h2 className={heading + " mr-auto"}>{title}</h2>
            {alerts}
            {notes}
            <button className={primary} onClick={full}>
              全文预览 →
            </button>
          </header>
          <div className="grid min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white lg:grid-cols-[240px_minmax(0,1fr)]">
            <aside className="min-w-0 bg-slate-50 p-4">
              <div className={row + " justify-between"}>
                <b>审核目录</b>
                <span className="text-xs">
                  已核对 {checked.length} / {sections.length}
                </span>
              </div>
              <progress
                className="my-3 h-1.5 w-full accent-emerald-600"
                value={checked.length}
                max={sections.length}
              />
              <nav
                aria-label="审核章节"
                className="flex gap-1 overflow-auto lg:max-h-[65vh] lg:flex-col"
              >
                {sections.map((s, j) => (
                  <button
                    key={j}
                    aria-current={j === section ? "step" : undefined}
                    className="flex shrink-0 items-center gap-2 rounded-lg p-3 text-left text-sm hover:bg-sky-50 aria-[current=step]:bg-sky-100 aria-[current=step]:font-semibold aria-[current=step]:text-sky-800"
                    onClick={() => edit(j)}
                  >
                    <span className="text-emerald-700">
                      {checked.includes(j)
                        ? "✓"
                        : String(j + 1).padStart(2, "0")}
                    </span>
                    <span className="break-all">{s.label}</span>
                    {issues.some((x) => targets(x).includes(j)) && (
                      <span
                        className="ml-auto text-amber-600"
                        aria-label="有关联提醒"
                      >
                        ●
                      </span>
                    )}
                  </button>
                ))}
              </nav>
            </aside>
            <section className="min-w-0 space-y-4 p-5 sm:p-7">
              <div className={row}>
                <h3 className={heading}>{current.label}</h3>
                <button
                  className={link + " ml-auto"}
                  onClick={() => setDialog("compare")}
                >
                  对照初稿
                </button>
              </div>
              {related.length > 0 && (
                <button
                  className="w-full rounded-lg bg-amber-50 p-3 text-left text-sm text-amber-900"
                  onClick={() => setDialog("issues")}
                >
                  {related[0]?.title} · 查看提醒 →
                </button>
              )}
              {section === 0 && stats && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    ["平均分", stats.mean?.toFixed(2)],
                    [
                      "及格率",
                      stats.passRate === null
                        ? null
                        : (stats.passRate * 100).toFixed(2) + "%",
                    ],
                    [
                      "优秀率",
                      stats.excellentRate === null
                        ? null
                        : (stats.excellentRate * 100).toFixed(2) + "%",
                    ],
                    ["有效人数", stats.participantCount],
                  ].map(([name, value]) => (
                    <div
                      className="rounded-lg bg-slate-50 p-3 text-xs"
                      key={name}
                    >
                      {name}
                      <strong className="block text-lg">{value ?? "—"}</strong>
                    </div>
                  ))}
                </div>
              )}
              <div className={row}>
                <b>报告正文</b>
                <span className="ml-auto text-xs text-slate-500">
                  {current.value === current.original
                    ? report.aiStatus === "FALLBACK"
                      ? "基础分析初稿"
                      : "AI 分析初稿"
                    : "本页暂存"}{" "}
                  · {current.value.length} / {sectionLimit(section)}
                </span>
              </div>
              <textarea
                key={section}
                aria-label={current.label}
                rows={section === sections.length - 1 ? 16 : 8}
                maxLength={sectionLimit(section)}
                className="w-full rounded-lg border border-slate-300 p-4 leading-8"
                value={current.value}
                onChange={(e) => change(e.target.value)}
              />
              {charts.notice && (
                <div className="text-sm text-slate-500" role="status">
                  {charts.notice}
                </div>
              )}
              {charts.render(section, current.label)}
              <div className={row}>
                <button
                  className={button}
                  disabled={!section}
                  onClick={() => edit(section - 1)}
                >
                  上一节
                </button>
                <button
                  className={link + " ml-auto"}
                  onClick={() =>
                    section === sections.length - 1 ? full() : edit(section + 1)
                  }
                >
                  稍后核对
                </button>
                <button
                  className={primary}
                  disabled={!current.value.trim()}
                  onClick={next}
                >
                  确认并继续 →
                </button>
              </div>
            </section>
          </div>
          {warning}
        </>
      )}
      <EditorDialog
        open={dialog !== null}
        showCloseButton
        title={
          dialog === "issues"
            ? "初稿审核提醒"
            : dialog === "notes"
              ? "本次审核备注"
              : dialog === "leave"
                ? "离开审核？"
                : "对照初稿"
        }
        onClose={() => setDialog(null)}
      >
        {dialog === "issues" && (
          <div className="divide-y">
            {!issues.length && <p>当前没有审核提醒。</p>}
            {issues.map((x, j) => (
              <div className="space-y-2 py-4 text-sm" key={j}>
                <b className={qualityAuditSeverity[x.severity].color}>
                  {qualityAuditSeverity[x.severity].label}
                </b>
                　<strong>{x.title}</strong>
                <p>
                  {x.code === "AI_NARRATIVE_FALLBACK"
                    ? "本次使用基础文本，请结合教学情况完善分析。"
                    : x.message}
                </p>
                <p>{x.action}</p>
                {targets(x).map((n) => (
                  <button
                    key={n}
                    disabled={busy}
                    className={link + " mr-3"}
                    onClick={() => edit(n)}
                  >
                    前往{sections[n]?.label} →
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
        {dialog === "notes" && (
          <label>
            选填，仅平台留痕，不写入报告正文。
            <textarea
              disabled={busy}
              rows={5}
              maxLength={1000}
              value={reviewComment}
              className="my-3 w-full rounded-lg border p-3"
              onChange={(e) => {
                setComment(e.target.value);
                setConsent(false);
              }}
            />
          </label>
        )}
        {dialog === "compare" && (
          <div className="space-y-4 break-words whitespace-pre-wrap">
            <b>初稿</b>
            <p>{current.original}</p>
            <b>当前正文</b>
            <p>{current.value}</p>
            <button
              type="button"
              className={button}
              onClick={() => {
                change(current.original);
                setDialog(null);
              }}
            >
              恢复本节初稿
            </button>
          </div>
        )}
        {dialog === "leave" && <p>离开审核会丢失未定稿的修改及备注。</p>}
        <div className={row + " mt-4 justify-end"}>
          <button className={button} onClick={() => setDialog(null)}>
            {dialog === "leave" ? "继续审核" : "完成"}
          </button>
          {dialog === "leave" && (
            <button className={primary} onClick={goBack}>
              放弃修改并返回
            </button>
          )}
        </div>
      </EditorDialog>
    </div>
  );
}
