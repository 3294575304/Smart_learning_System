"use client";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CourseFeatureGuide } from "@/components/courses/course-feature-guide";
import { FieldRequirement } from "@/components/ui/field-requirement";
import {
  ASSIGNMENT_CATEGORY_LABELS,
  type AssignmentCategoryValue,
} from "@/services/assignments/category";
import { useRememberedSelection } from "@/components/dashboard/navigation-memory";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { FileDropzone } from "@/components/ui/file-dropzone";
import { TemplateFormatHint } from "@/components/ui/template-format-hint";
import { Download, RefreshCw, Send, ArrowUpRight } from "lucide-react";
import { correctGradeEntrySchema } from "@/services/gradebook/schemas";
import { examTypeLabel } from "@/services/exams/exam-types";

type Revision = {
  revisionNumber: number;
  status: string;
  score: string | null;
};
type Item = {
  id: string;
  name: string;
  maxScore: string;
  sourceType: string;
  componentId: string;
  entries: Array<{ studentId: string; revisions: Revision[] }>;
};
type Student = {
  id: string;
  studentNo: string | null;
  displayName: string;
  latestGrade: {
    componentResultsJson?: Array<{
      componentId: string;
      score: string | null;
      status: string;
    }>;
    effectiveStatus: string;
    effectiveScore: string | null;
  } | null;
};
type Workspace = {
  gradebook: {
    id: string;
    course: { name: string };
    classroom: { name: string };
    scheme: {
      components: Array<{
        id: string;
        name: string;
        sourceType: string;
        type: string;
        weight: string;
      }>;
    };
  };
  items: Item[];
  students: Student[];
  assignments: Array<{
    id: string;
    title: string;
    status: string;
    examSession: { type: string } | null;
    category: AssignmentCategoryValue;
    categoryNeedsReview: boolean;
    syncBlockedReasons: Record<string, string | null>;
    legacyBindingWarning: boolean;
  }>;
  currentPublication: { versionNumber: number; publishedAt: string } | null;
};

const statusOptions = [
  ["SCORED", "数值成绩"],
  ["NOT_ENTERED", "尚未录入"],
  ["ABSENT", "缺考"],
  ["DEFERRED", "缓考"],
  ["LEAVE", "请假"],
  ["EXEMPT", "免修/不参与"],
  ["CHEATING", "作弊"],
  ["OTHER", "其他"],
] as const;

async function requestJson(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const payload = (await response.json()) as {
    success: boolean;
    data?: unknown;
    error?: string;
  };
  if (!response.ok || !payload.success)
    throw new Error(payload.error ?? "请求失败。");
  return payload.data;
}

export function GradebookWorkspace({
  gradebookId,
  courseId,
}: {
  gradebookId: string;
  courseId: string;
}) {
  const [data, setData] = useState<Workspace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [section, setSection] = useRememberedSelection<"grades" | "sources">(
    "gradebook-section",
    "grades",
    ["grades", "sources"],
  );
  const [needsCalculation, setNeedsCalculation] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [itemFilter, setItemFilter] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<{
    item: Item;
    student: Student;
    status: string;
    score: string;
    reason: string;
    expectedRevisionNumber: number;
    idempotencyKey: string;
  } | null>(null);
  const [componentId, setComponentId] = useState("");
  const [assignmentId, setAssignmentId] = useState("");
  const [fileInputVersion, setFileInputVersion] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{
    id: string;
    validRows: number;
    invalidRows: number;
    rows: Array<{
      rowNumber: number;
      studentNo: string;
      previewStatus: string;
      errorDetail?: { message?: string };
    }>;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(
        (await requestJson(
          `/api/teacher/gradebooks/${gradebookId}`,
        )) as Workspace,
      );
      setError(null);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "加载失败。");
      return false;
    }
  }, [gradebookId]);
  useEffect(() => {
    void load();
  }, [load]);

  const platformComponents = useMemo(
    () =>
      data?.gradebook.scheme.components.filter(
        (item) =>
          item.sourceType === "PLATFORM_ASSIGNMENT" ||
          item.type === "MIDTERM_EXAM" ||
          item.type === "FINAL_EXAM",
      ) ?? [],
    [data],
  );
  const [pendingConfirm, setPendingConfirm] = useState<{
    url: string;
    body?: unknown;
    kind: "execute" | "publish";
  } | null>(null);

  async function runAction(url: string, body?: unknown) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await requestJson(url, {
        method: "POST",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const refreshed = await load();
      const isCalculated =
        url.endsWith("/recalculate") || url.endsWith("/publish");
      setNeedsCalculation(!isCalculated);
      if (url.endsWith("/execute")) {
        setPreview(null);
        setFile(null);
        setFileInputVersion((value) => value + 1);
      }
      if (refreshed)
        setMessage(
          url.endsWith("/publish")
            ? "已重新计算并发布正式成绩，可导出完整成绩单。"
            : url.endsWith("/recalculate")
              ? "总评已更新，核对后可发布正式成绩。"
              : "成绩已更新，请计算总评后核对。",
        );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "操作失败。");
    } finally {
      setBusy(false);
    }
  }

  async function action(url: string, body?: unknown) {
    if (busy) return;
    if (url.endsWith("/execute")) {
      setPendingConfirm({ url, body, kind: "execute" });
      return;
    }
    if (url.endsWith("/publish")) {
      setPendingConfirm({ url, body, kind: "publish" });
      return;
    }
    await runAction(url, body);
  }
  function edit(item: Item, student: Student) {
    const current = item.entries.find((entry) => entry.studentId === student.id)
      ?.revisions[0];
    setEditing({
      item,
      student,
      status: current?.status ?? "SCORED",
      score: current?.score ?? "",
      reason: "",
      expectedRevisionNumber: current?.revisionNumber ?? 0,
      idempotencyKey: crypto.randomUUID(),
    });
    setError(null);
    setMessage(null);
  }
  async function saveEdit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || busy) return;
    const {
      item,
      student,
      status,
      score,
      reason,
      expectedRevisionNumber,
      idempotencyKey,
    } = editing;
    const input = correctGradeEntrySchema.safeParse({
      status,
      score: status === "SCORED" && score.trim() ? Number(score) : null,
      reason,
      expectedRevisionNumber,
      idempotencyKey,
    });
    if (!input.success) {
      setError("请检查成绩状态、分数和修正原因。");
      return;
    }
    if (input.data.score !== null && input.data.score > Number(item.maxScore)) {
      setError(`分数不能超过满分 ${item.maxScore}。`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await requestJson(
        `/api/teacher/gradebooks/${gradebookId}/items/${item.id}/students/${student.id}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input.data),
        },
      );
      const refreshed = await load();
      setNeedsCalculation(true);
      setEditing(null);
      if (refreshed)
        setMessage("成绩已保存。请重新计算总评，确认后发布正式版本。");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "录入失败。");
    } finally {
      setBusy(false);
    }
  }
  async function upload() {
    if (!file || busy) return;
    setPreview(null);
    setMessage(null);
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("file", file);
    form.set("idempotencyKey", crypto.randomUUID());
    try {
      setPreview(
        (await requestJson(`/api/teacher/gradebooks/${gradebookId}/imports`, {
          method: "POST",
          body: form,
        })) as typeof preview,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "预览失败。");
    } finally {
      setBusy(false);
    }
  }

  const filteredStudents = (data?.students ?? []).filter((student) =>
    `${student.studentNo ?? ""} ${student.displayName}`
      .toLowerCase()
      .includes(keyword.trim().toLowerCase()),
  );
  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / 20));
  const currentPage = Math.min(page, totalPages);
  const visibleStudents = filteredStudents.slice(
    (currentPage - 1) * 20,
    currentPage * 20,
  );
  const visibleItems = (data?.items ?? []).filter(
    (item) => !itemFilter || item.componentId === itemFilter,
  );
  const statusLabel = (value: string) =>
    statusOptions.find(([status]) => status === value)?.[1] ?? "其他";
  if (!data)
    return (
      <div className="rounded-xl border bg-white p-6">
        {error ?? "正在加载成绩台账…"}
        {error && (
          <button className="ml-3 underline" onClick={() => void load()}>
            重试
          </button>
        )}
      </div>
    );
  return (
    <div className="space-y-6">
      {message && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700"
        >
          {message}
        </div>
      )}
      {editing && (
        <form
          onSubmit={saveEdit}
          className="sticky top-20 z-20 space-y-3 rounded-xl border border-sky-200 bg-white p-5 shadow-lg"
        >
          <h2 className="font-semibold">
            修改成绩 · {editing.student.displayName} · {editing.item.name}
          </h2>
          <p className="text-xs text-slate-500">
            满分 {editing.item.maxScore}
            ，修改保留历史修订；不会自动覆盖已发布的正式成绩。
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-sm">
              <span>
                成绩状态
                <FieldRequirement />
              </span>
              <select
                disabled={busy}
                value={editing.status}
                onChange={(e) =>
                  setEditing({ ...editing, status: e.target.value })
                }
                className="block w-full rounded-md border p-2"
              >
                {statusOptions.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-sm">
              分数
              {editing.status === "SCORED" ? <FieldRequirement /> : null}
              <input
                type="number"
                step="any"
                min="0"
                max={editing.item.maxScore}
                required={editing.status === "SCORED"}
                disabled={busy || editing.status !== "SCORED"}
                value={editing.status === "SCORED" ? editing.score : ""}
                onChange={(e) =>
                  setEditing({ ...editing, score: e.target.value })
                }
                className="block w-full rounded-md border p-2"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span>
                修正原因
                <FieldRequirement />
              </span>
              <input
                required
                maxLength={500}
                disabled={busy}
                value={editing.reason}
                onChange={(e) =>
                  setEditing({ ...editing, reason: e.target.value })
                }
                className="block w-full rounded-md border p-2"
              />
            </label>
          </div>
          <div className="flex gap-2">
            <button
              disabled={busy}
              className="rounded-md bg-sky-700 px-4 py-2 text-sm text-white"
            >
              {busy ? "保存中…" : "保存修订"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditing(null)}
              className="rounded-md border px-4 py-2 text-sm"
            >
              取消
            </button>
          </div>
        </form>
      )}
      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
          <button className="ml-3 underline" onClick={() => void load()}>
            重试
          </button>
        </div>
      ) : null}
      <CourseFeatureGuide
        courseId={courseId}
        featureKey="gradebook"
        title="班级成绩台账"
        autoShow={data.students.length === 0 || data.items.length === 0}
        steps={[
          {
            title: "同步作业/考试或导入外部成绩",
            description:
              "切换到「同步与导入」页签，可将平台已批改的作业/考试成绩一键同步，或上传 Excel 导入线下成绩。",
            targetSelector: '[data-guide-target="gradebook-sources"]',
          },
          {
            title: "核对成绩明细与修正异常项",
            description:
              "在「成绩明细」中点击任意学生分项分数即可修订分数或标记缺考、缓考、免修等特殊状态。",
            targetSelector: '[data-guide-target="gradebook-grades"]',
          },
          {
            title: "计算总评并发布正式成绩",
            description:
              "核对无误后点击「计算总评」更新总分，再点击「发布正式成绩」，导出成绩单与教学质量报告将引用该版本。",
            targetSelector: '[data-guide-target="gradebook-publish"]',
          },
        ]}
        prerequisites={[
          {
            label:
              data.students.length > 0
                ? `本班已有 ${data.students.length} 名在读学生`
                : "本班暂无在读学生，请先导入学生名单",
            ready: data.students.length > 0,
            actionLabel: "去导入学生名单",
            actionHref: `/teacher/courses/${courseId}/students`,
          },
          {
            label: `已绑定 ${data.gradebook.scheme.components.length} 项正式考核组成`,
            ready: data.gradebook.scheme.components.length > 0,
          },
        ]}
      />

      {/* 顶部 4 格 KPI 摘要带 */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-[6px] border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">当前台账状态</p>
          <p className="mt-1">
            <span
              className={`inline-flex rounded-[3px] border px-2 py-0.5 text-xs font-semibold ${
                data.currentPublication
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-amber-200 bg-amber-50 text-amber-700"
              }`}
            >
              {data.currentPublication
                ? `已发布 · v${data.currentPublication.versionNumber}`
                : "草稿 · 待发布"}
            </span>
          </p>
        </div>
        <div className="rounded-[6px] border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">在读学生 / 考核组成</p>
          <p className="mt-1 text-base font-bold text-slate-900 tabular-nums">
            {data.students.length} 人{" "}
            <span className="text-xs font-normal text-slate-400">
              · {data.gradebook.scheme.components.length} 项考核
            </span>
          </p>
        </div>
        <div className="rounded-[6px] border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">已计算总评均分</p>
          <p className="mt-1 text-base font-bold text-[#1b56e8] tabular-nums">
            {(() => {
              const scored = data.students
                .map((s) =>
                  s.latestGrade?.effectiveStatus === "SCORED" &&
                  s.latestGrade.effectiveScore != null
                    ? Number(s.latestGrade.effectiveScore)
                    : null,
                )
                .filter((v): v is number => v !== null && Number.isFinite(v));
              return scored.length
                ? (scored.reduce((a, b) => a + b, 0) / scored.length).toFixed(1)
                : "—";
            })()}
          </p>
        </div>
        <div className="rounded-[6px] border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">待计算 / 特殊状态</p>
          <p className="mt-1 text-base font-bold text-slate-900 tabular-nums">
            {
              data.students.filter(
                (s) =>
                  !s.latestGrade || s.latestGrade.effectiveStatus !== "SCORED",
              ).length
            }{" "}
            <span className="text-xs font-normal text-slate-400">人</span>
          </p>
        </div>
      </div>

      {/* 吸顶主操作与工作区切换条 */}
      <section className="rounded-[6px] border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {data.gradebook.classroom.name}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {needsCalculation
                ? "分项已修改，总评待更新；发布时会自动重新计算。"
                : "先核对分项与总评再发布；导出与教学质量报告均采用最近一次正式发布版本。"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              data-guide-target="gradebook-recalc"
              disabled={busy || !data.students.length}
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              onClick={() =>
                void action(
                  `/api/teacher/gradebooks/${gradebookId}/recalculate`,
                )
              }
            >
              <RefreshCw size={14} />
              计算总评
            </button>
            <button
              data-guide-target="gradebook-publish"
              disabled={busy || !data.students.length}
              className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#1b56e8] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#1546c4] disabled:opacity-50"
              onClick={() =>
                void action(`/api/teacher/gradebooks/${gradebookId}/publish`)
              }
            >
              <Send size={14} />
              {busy ? "正在处理…" : "发布正式成绩"}
            </button>
            {data.currentPublication ? (
              <a
                className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#1b56e8]/30 bg-[#eef4ff] px-3 py-1.5 text-xs font-medium text-[#1b56e8] hover:bg-[#e1ecff]"
                href={`/api/teacher/gradebooks/${gradebookId}/export`}
              >
                <Download size={14} />
                导出完整成绩单
              </a>
            ) : null}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <div
            className="inline-flex rounded-[4px] bg-slate-100 p-0.5"
            role="group"
            aria-label="台账工作区"
          >
            {(
              [
                ["grades", "成绩明细"],
                ["sources", "同步与导入"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                data-guide-target={`gradebook-${value}`}
                aria-pressed={section === value}
                onClick={() => setSection(value)}
                className={`rounded-[3px] px-3.5 py-1.5 text-xs font-medium transition ${
                  section === value
                    ? "bg-white text-[#1b56e8] shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <Link
            className="inline-flex items-center gap-1 rounded-[4px] border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-[#1b56e8]/40 hover:text-[#1b56e8]"
            href={`/teacher/courses/${courseId}/gradebook/${gradebookId}/outcome-attainment`}
          >
            课程目标达成度
            <ArrowUpRight size={14} />
          </Link>
        </div>
      </section>
      <section
        hidden={section !== "sources"}
        className="rounded-2xl border bg-white p-5 sm:p-6"
      >
        <h2 className="font-semibold">同步平台作业或考试成绩</h2>
        <p className="mt-2 text-sm text-slate-500">
          选择匹配的考核项目与作业或考试，将已发布的作答成绩同步到台账。总评占比来自台账绑定的正式考核方案；仅同步已公布的最新有效成绩，每份作业百分制换算后等权平均。规则未确认或原台账冲突时不可同步。
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <select
            className="rounded-md border px-3 py-2 text-sm"
            aria-label="同步目标考核项目"
            disabled={busy}
            value={componentId}
            onChange={(event) => setComponentId(event.target.value)}
          >
            <option value="">选择考核项目</option>
            {platformComponents.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <select
            className="rounded-md border px-3 py-2 text-sm"
            aria-label="同步来源作业"
            disabled={busy}
            value={assignmentId}
            onChange={(event) => setAssignmentId(event.target.value)}
          >
            <option value="">选择已发布作业或考试</option>
            {data.assignments
              .filter((item) => item.status !== "DRAFT")
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.examSession
                    ? examTypeLabel(item.examSession.type)
                    : ASSIGNMENT_CATEGORY_LABELS[item.category]}{" "}
                  · {item.title}
                  {item.legacyBindingWarning ? "（原台账待核对）" : ""}
                </option>
              ))}
          </select>
          <button
            disabled={
              busy ||
              !componentId ||
              !assignmentId ||
              Boolean(
                data.assignments.find((item) => item.id === assignmentId)
                  ?.syncBlockedReasons[componentId],
              )
            }
            className="rounded-md border px-3 py-2 text-sm disabled:opacity-50"
            onClick={() =>
              void action(
                `/api/teacher/gradebooks/${gradebookId}/platform-sync`,
                { componentId, assignmentId },
              )
            }
          >
            同步正式结果
          </button>
        </div>
        {assignmentId &&
        componentId &&
        data.assignments.find((item) => item.id === assignmentId)
          ?.syncBlockedReasons[componentId] ? (
          <p role="status" className="mt-2 text-sm text-amber-800">
            {
              data.assignments.find((item) => item.id === assignmentId)
                ?.syncBlockedReasons[componentId]
            }{" "}
            请到考核方案审核并发布新版本；旧台账仍使用原正式版本，需明确创建对应新版本台账。
          </p>
        ) : null}
        {data.assignments.some((item) => item.legacyBindingWarning) ? (
          <p className="mt-2 text-xs text-amber-800">
            存在旧作业分类与原台账规则不一致的记录，原关联和历史成绩保留，不会自动迁移。
          </p>
        ) : null}
      </section>
      <section
        hidden={section !== "grades"}
        className="rounded-2xl border bg-white p-5 sm:p-6"
      >
        <h2 className="font-semibold">班级成绩明细</h2>
        <p className="mt-1 text-xs text-slate-500">
          总览按考核项目汇总；选择项目后查看和编辑每次成绩。汇总与总评来自最近一次计算。
        </p>
        <div className="mt-3 flex flex-wrap gap-3">
          <input
            aria-label="搜索学生姓名或学号"
            placeholder="搜索姓名或学号"
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              setPage(1);
            }}
            className="rounded-md border px-3 py-2 text-sm"
          />
          <select
            aria-label="筛选成绩考核项目"
            value={itemFilter}
            onChange={(e) => setItemFilter(e.target.value)}
            className="rounded-md border px-3 py-2 text-sm"
          >
            <option value="">考核总览</option>
            {data.gradebook.scheme.components.map((component) => (
              <option key={component.id} value={component.id}>
                {component.name}
              </option>
            ))}
          </select>
          <span className="self-center text-xs text-slate-500">
            {filteredStudents.length} 位学生 ·{" "}
            {itemFilter ? `${visibleItems.length} 个成绩项` : "考核项目汇总"}
          </span>
        </div>
        <div className="mt-3 max-h-[600px] overflow-auto rounded-lg border">
          {data.students.length ? (
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="sticky top-0 left-0 z-20 min-w-40 bg-sky-50 p-3">
                    学号 / 姓名
                  </th>
                  {!itemFilter &&
                    data.gradebook.scheme.components.map((component) => (
                      <th
                        key={component.id}
                        className="sticky top-0 z-10 min-w-32 bg-sky-50 p-3"
                      >
                        <button
                          className="text-left text-sky-700 hover:underline"
                          onClick={() => setItemFilter(component.id)}
                        >
                          {component.name}
                          <span className="block text-xs font-normal text-slate-500">
                            权重 {Number(component.weight)}% · 查看明细
                          </span>
                        </button>
                      </th>
                    ))}
                  {itemFilter &&
                    visibleItems.map((item) => (
                      <th
                        className="sticky top-0 z-10 min-w-36 border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-700"
                        key={item.id}
                      >
                        {item.name}
                        <span className="block text-[11px] font-normal text-slate-500">
                          满分 {item.maxScore}
                        </span>
                      </th>
                    ))}
                  <th className="sticky top-0 right-0 z-20 min-w-24 border-b border-l border-slate-200 bg-[#f0f6ff] px-3 py-2.5 text-xs font-semibold text-[#1b56e8]">
                    总评
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleStudents.map((student) => (
                  <tr
                    className="border-b border-slate-100 hover:bg-slate-50/70"
                    key={student.id}
                  >
                    <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-3 py-2.5 text-xs">
                      <span className="font-semibold text-slate-900">
                        {student.studentNo ?? "—"}
                      </span>
                      <span className="block text-slate-600">
                        {student.displayName}
                      </span>
                    </td>
                    {!itemFilter &&
                      data.gradebook.scheme.components.map((component) => {
                        const result =
                          student.latestGrade?.componentResultsJson?.find(
                            (row) => row.componentId === component.id,
                          );
                        return (
                          <td className="p-3 tabular-nums" key={component.id}>
                            {result?.score != null
                              ? Number(result.score).toFixed(2)
                              : result?.status === "EXEMPT"
                                ? "免修"
                                : "待完善"}
                          </td>
                        );
                      })}
                    {itemFilter &&
                      visibleItems.map((item) => {
                        const current = item.entries.find(
                          (entry) => entry.studentId === student.id,
                        )?.revisions[0];
                        return (
                          <td className="p-2" key={item.id}>
                            <button
                              className={`rounded-[3px] border px-2 py-1 text-left text-xs transition ${
                                !current || current.status === "NOT_ENTERED"
                                  ? "border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100"
                                  : "border-slate-200 bg-white text-slate-800 hover:border-[#1b56e8] hover:bg-[#eef4ff]"
                              }`}
                              disabled={busy}
                              aria-label={`编辑${student.displayName}的${item.name}成绩`}
                              onClick={() => void edit(item, student)}
                            >
                              {current
                                ? current.status === "SCORED"
                                  ? current.score
                                  : statusLabel(current.status)
                                : "未录入"}
                            </button>
                          </td>
                        );
                      })}
                    <td className="sticky right-0 z-10 border-l border-slate-200 bg-[#fafcff] px-3 py-2.5 text-xs font-semibold text-[#1b56e8] tabular-nums">
                      {student.latestGrade
                        ? student.latestGrade.effectiveStatus === "SCORED"
                          ? student.latestGrade.effectiveScore
                          : statusLabel(student.latestGrade.effectiveStatus)
                        : "待计算"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="mt-3 text-sm text-gray-500">班级暂无在读学生。</p>
          )}
        </div>
        {data.students.length > 0 && filteredStudents.length === 0 && (
          <p className="mt-3 text-sm text-slate-500">
            没有匹配的学生，请调整搜索条件。
          </p>
        )}
        <div className="mt-3 flex items-center justify-between text-sm">
          <span>
            第 {currentPage} / {totalPages} 页
          </span>
          <div className="flex gap-2">
            <button
              disabled={currentPage <= 1}
              onClick={() => setPage(currentPage - 1)}
              className="rounded-md border px-3 py-1 disabled:opacity-40"
            >
              上一页
            </button>
            <button
              disabled={currentPage >= totalPages}
              onClick={() => setPage(currentPage + 1)}
              className="rounded-md border px-3 py-1 disabled:opacity-40"
            >
              下一页
            </button>
          </div>
        </div>
      </section>
      <section
        hidden={section !== "sources"}
        className="rounded-2xl border bg-white p-5 sm:p-6"
      >
        <h2 className="font-semibold">导入外部成绩</h2>
        <div className="mt-3 space-y-3">
          <FileDropzone
            requirement="required"
            key={fileInputVersion}
            accept=".xls,.xlsx"
            ariaLabel="选择外部成绩文件"
            buttonLabel="选择成绩表"
            compact
            description="支持 .xls、.xlsx 成绩工作簿。系统模板中“总评”页的总评成绩列为正式成绩，加权计算参考列仅供核对。"
            disabled={busy}
            onFilesSelected={(files) => {
              setFile(files[0] ?? null);
              setPreview(null);
            }}
            selectedSummary={file?.name ?? null}
            title="将外部成绩 Excel 文件拖拽到此处，或点击选择"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              disabled={busy || !file}
              className="rounded-[8px] border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              onClick={() => void upload()}
              type="button"
            >
              上传并预览
            </button>
            <Link
              className="inline-flex items-center gap-2 rounded-[8px] px-2.5 py-2 text-sm text-sky-700 hover:bg-sky-50"
              download
              href="/api/teacher/gradebooks/system-template"
            >
              <Download size={16} />
              下载系统通用模板
            </Link>
          </div>
          <TemplateFormatHint>
            如果因文件格式或表头原因预览失败，请下载系统通用模板，填写后重新上传。
          </TemplateFormatHint>
        </div>
        {preview ? (
          <div className="mt-4 rounded-lg bg-sky-50/70 p-4 text-sm">
            <p>
              有效 {preview.validRows} 行，错误 {preview.invalidRows} 行。
            </p>
            {preview.rows
              .filter((row) => row.previewStatus !== "VALID")
              .slice(0, 20)
              .map((row) => (
                <p className="mt-1 text-red-700" key={row.rowNumber}>
                  第 {row.rowNumber} 行（{row.studentNo || "无学号"}）：
                  {row.errorDetail?.message ?? row.previewStatus}
                </p>
              ))}
            <button
              disabled={
                busy || preview.invalidRows > 0 || preview.validRows === 0
              }
              className="mt-3 rounded-md bg-sky-700 px-3 py-2 text-sm text-white disabled:opacity-50"
              onClick={() =>
                void action(`/api/teacher/grade-imports/${preview.id}/execute`)
              }
            >
              确认执行
            </button>
          </div>
        ) : null}
      </section>

      <ConfirmDialog
        busy={busy}
        cancelLabel="返回核对"
        confirmLabel={
          pendingConfirm?.kind === "publish" ? "确认计算并发布" : "确认导入台账"
        }
        onCancel={() => {
          if (!busy) setPendingConfirm(null);
        }}
        onConfirm={() => {
          const target = pendingConfirm;
          setPendingConfirm(null);
          if (target) void runAction(target.url, target.body);
        }}
        open={pendingConfirm !== null}
        title={
          pendingConfirm?.kind === "publish"
            ? "发布正式成绩"
            : "确认导入成绩预览"
        }
        tone={pendingConfirm?.kind === "publish" ? "warning" : "info"}
      >
        {pendingConfirm?.kind === "publish" ? (
          <p>
            发布时会自动重新计算全部学生成绩，并向学生公开正式结果。请确认已核对所有分项成绩与缺考/缓考等特殊状态。
          </p>
        ) : pendingConfirm?.kind === "execute" ? (
          <p>
            确认将预览中的有效成绩写入台账？导入完成后仍需核对总评并发布正式成绩。
          </p>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
