"use client";

import { CourseSurveyMode, CourseSurveyStatus } from "@prisma/client";
import { ClipboardCheck, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { EditorDialog } from "@/components/assignments/editor-dialog";
import { requestCourseSurveyApi } from "@/components/course-surveys/request";
import { EmptyState } from "@/components/dashboard/empty-state";
import { FieldRequirement } from "@/components/ui/field-requirement";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { TaskProgressStrip } from "@/components/ui/task-progress-strip";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";

interface SurveyItem {
  id: string;
  title: string;
  status: CourseSurveyStatus;
  mode: CourseSurveyMode;
  opensAt: string | Date;
  dueAt: string | Date;
  classroom: { id: string; name: string };
  sourcePublishedSyllabusStructure?: {
    id: string;
    versionNumber: number;
  } | null;
  _count: { responses: number; participations: number };
  summaryRevisions: Array<{
    responseCount: number;
    eligibleCount: number;
    isSuppressed: boolean;
  }>;
}

type SurveyFilterTab = "ALL" | "DRAFT" | "ACTIVE" | "ENDED";

function isEndedStatus(status: CourseSurveyStatus): boolean {
  return (
    status === CourseSurveyStatus.CLOSED ||
    status === CourseSurveyStatus.ARCHIVED
  );
}

function surveyStatusDisplay(survey: Pick<SurveyItem, "status" | "opensAt">): {
  label: string;
  tone: StatusTone;
} {
  if (survey.status === CourseSurveyStatus.DRAFT) {
    return { label: "草稿", tone: "warning" };
  }
  if (survey.status === CourseSurveyStatus.PUBLISHED) {
    const scheduled = new Date(survey.opensAt).getTime() > Date.now();
    return scheduled
      ? { label: "待开放", tone: "info" }
      : { label: "进行中", tone: "success" };
  }
  return { label: "已结束", tone: "neutral" };
}

function localInput(date: Date): string {
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 16);
}

function formatDateTime(value: string | Date): string {
  return new Date(value).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
}

const STATUS_FILTER_TABS: Array<{ value: SurveyFilterTab; label: string }> = [
  { value: "ALL", label: "全部" },
  { value: "DRAFT", label: "草稿" },
  { value: "ACTIVE", label: "进行中" },
  { value: "ENDED", label: "已结束" },
];

export function SurveyListWorkspace({
  courseId,
  courseName,
  classrooms,
  initialSurveys,
  initialClassroomId,
}: {
  courseId: string;
  courseName?: string;
  classrooms: Array<{ id: string; name: string }>;
  initialSurveys: SurveyItem[];
  initialClassroomId?: string;
}) {
  const router = useRouter();
  const defaults = useMemo(() => {
    const opensAt = new Date();
    const dueAt = new Date(opensAt.getTime() + 7 * 86_400_000);
    return { opensAt: localInput(opensAt), dueAt: localInput(dueAt) };
  }, []);
  const defaultTitle = courseName
    ? `${courseName}结课教学质量自评问卷`
    : "结课教学质量自评问卷";

  const [classroomFilter, setClassroomFilter] = useState(
    initialClassroomId ?? "",
  );
  const [statusFilter, setStatusFilter] = useState<SurveyFilterTab>("ALL");
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const scopedSurveys = useMemo(
    () =>
      classroomFilter
        ? initialSurveys.filter((item) => item.classroom.id === classroomFilter)
        : initialSurveys,
    [classroomFilter, initialSurveys],
  );

  const filteredSurveys = useMemo(() => {
    if (statusFilter === "ALL") return scopedSurveys;
    if (statusFilter === "DRAFT") {
      return scopedSurveys.filter(
        (item) => item.status === CourseSurveyStatus.DRAFT,
      );
    }
    if (statusFilter === "ACTIVE") {
      return scopedSurveys.filter(
        (item) => item.status === CourseSurveyStatus.PUBLISHED,
      );
    }
    return scopedSurveys.filter((item) => isEndedStatus(item.status));
  }, [scopedSurveys, statusFilter]);

  const tabCounts = useMemo(
    () => ({
      ALL: scopedSurveys.length,
      DRAFT: scopedSurveys.filter(
        (item) => item.status === CourseSurveyStatus.DRAFT,
      ).length,
      ACTIVE: scopedSurveys.filter(
        (item) => item.status === CourseSurveyStatus.PUBLISHED,
      ).length,
      ENDED: scopedSurveys.filter((item) => isEndedStatus(item.status)).length,
    }),
    [scopedSurveys],
  );

  async function create(form: HTMLFormElement) {
    const data = new FormData(form);
    const opensAtRaw = String(data.get("opensAt") ?? "");
    const dueAtRaw = String(data.get("dueAt") ?? "");
    const opensAtDate = new Date(opensAtRaw);
    const dueAtDate = new Date(dueAtRaw);
    if (
      Number.isNaN(opensAtDate.getTime()) ||
      Number.isNaN(dueAtDate.getTime())
    ) {
      setError("请选择有效的开放时间与截止时间。");
      return;
    }
    if (dueAtDate <= opensAtDate) {
      setError("截止时间必须晚于开放时间。");
      return;
    }

    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const created = await requestCourseSurveyApi<{ id: string }>(
        `/api/teacher/courses/${courseId}/surveys`,
        {
          method: "POST",
          body: JSON.stringify({
            classroomId: data.get("classroomId"),
            title: data.get("title"),
            description: data.get("description"),
            instructions: "本问卷不计入课程成绩，请根据真实学习体验作答。",
            mode: data.get("mode"),
            opensAt: opensAtDate.toISOString(),
            dueAt: dueAtDate.toISOString(),
          }),
        },
      );
      setSuccess("已根据当前正式教学大纲生成问卷草稿。");
      setCreateOpen(false);
      router.push(`/teacher/courses/${courseId}/surveys/${created.id}`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "生成失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="tt-fbar-card px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {classrooms.length > 1 ? (
              <>
                <label className="flex items-center gap-2 text-[13px] text-slate-600">
                  <span className="shrink-0 font-medium text-slate-700">
                    班级
                  </span>
                  <select
                    aria-label="按班级筛选问卷"
                    className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                    onChange={(event) => setClassroomFilter(event.target.value)}
                    value={classroomFilter}
                  >
                    <option value="">全部班级（{initialSurveys.length}）</option>
                    {classrooms.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <span
                  aria-hidden="true"
                  className="hidden h-5 w-px bg-slate-200 sm:inline-block"
                />
              </>
            ) : null}
            <div data-guide-target="survey-filters">
              <SegmentedTabs
                ariaLabel="按状态筛选问卷"
                items={STATUS_FILTER_TABS.map((tab) => ({
                  value: tab.value,
                  label: `${tab.label} ${tabCounts[tab.value]}`,
                }))}
                onChange={(next) => setStatusFilter(next as SurveyFilterTab)}
                value={statusFilter}
              />
            </div>
          </div>
          <button
            data-guide-target="survey-create"
            className="tt-btn disabled:opacity-50"
            disabled={classrooms.length === 0}
            onClick={() => {
              setError(null);
              setCreateOpen(true);
            }}
            type="button"
          >
            <Plus aria-hidden="true" className="size-4" />
            新建问卷草稿
          </button>
        </div>
      </div>

      {success ? (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {success}
        </p>
      ) : null}

      <section data-guide-target="survey-list" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">课程问卷</h2>
          <span className="text-xs text-slate-500">
            结课问卷不计入课程成绩 · 匿名模式启用小样本保护
          </span>
        </div>

        {filteredSurveys.length === 0 ? (
          <EmptyState
            action={
              statusFilter !== "ALL" || classroomFilter ? (
                <button
                  className="tt-btn-line"
                  onClick={() => {
                    setStatusFilter("ALL");
                    setClassroomFilter("");
                  }}
                  type="button"
                >
                  查看全部问卷
                </button>
              ) : classrooms.length > 0 ? (
                <button
                  className="tt-btn"
                  onClick={() => {
                    setError(null);
                    setCreateOpen(true);
                  }}
                  type="button"
                >
                  <Plus aria-hidden="true" className="size-4" />
                  生成第一份问卷草稿
                </button>
              ) : undefined
            }
            description={
              statusFilter !== "ALL" || classroomFilter
                ? "当前筛选条件下暂无结课问卷，可切换班级或状态查看。"
                : "发布正式教学大纲并关联班级后，可基于课程目标自动生成可审核问卷草稿。"
            }
            icon={ClipboardCheck}
            title={
              statusFilter !== "ALL" || classroomFilter
                ? "当前范围暂无问卷"
                : "尚未创建结课问卷"
            }
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {filteredSurveys.map((survey) => {
              const summary = survey.summaryRevisions[0];
              const statusDisplay = surveyStatusDisplay(survey);
              const rateNum =
                summary && summary.eligibleCount > 0
                  ? Math.min(
                      100,
                      (summary.responseCount / summary.eligibleCount) * 100,
                    )
                  : null;
              const syllabusVersion =
                survey.sourcePublishedSyllabusStructure?.versionNumber;
              return (
                <Link
                  className="group flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-sky-300 hover:bg-sky-50/30"
                  href={`/teacher/courses/${courseId}/surveys/${survey.id}`}
                  key={survey.id}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="font-semibold text-slate-900 group-hover:text-sky-800">
                        {survey.title}
                      </h3>
                      <StatusBadge tone={statusDisplay.tone}>
                        {statusDisplay.label}
                      </StatusBadge>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <span className="font-medium text-slate-800">
                        {survey.classroom.name}
                      </span>
                      <span aria-hidden="true">·</span>
                      <StatusBadge tone="neutral">
                        {survey.mode === "ANONYMOUS" ? "匿名收集" : "实名收集"}
                      </StatusBadge>
                      {syllabusVersion ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-500">
                            来源：教学大纲 v{syllabusVersion}
                          </span>
                        </>
                      ) : null}
                    </div>
                    <p className="mt-2 text-xs text-slate-500 tabular-nums">
                      {formatDateTime(survey.opensAt)} 至{" "}
                      {formatDateTime(survey.dueAt)}
                    </p>
                  </div>
                  {summary && rateNum !== null ? (
                    <div className="space-y-1.5 border-t border-slate-100 pt-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700 tabular-nums">
                          已回收 {summary.responseCount} /{" "}
                          {summary.eligibleCount} 份（{rateNum.toFixed(1)}%）
                        </span>
                        {summary.isSuppressed ? (
                          <span className="text-amber-700">
                            不足 5 份（小样本保护）
                          </span>
                        ) : null}
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-sky-700"
                          style={{ width: `${rateNum}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <p className="border-t border-slate-100 pt-2.5 text-xs text-slate-500 tabular-nums">
                      {survey.status === CourseSurveyStatus.DRAFT
                        ? "尚未发布 · 点击审核题目并设置开放时间"
                        : `已收到 ${survey._count.participations} 份回答`}
                    </p>
                  )}
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <EditorDialog
        busy={busy}
        onClose={() => {
          if (!busy) setCreateOpen(false);
        }}
        open={createOpen}
        title="从正式大纲生成问卷草稿"
      >
        <form
          data-validate-required=""
          className="mt-4 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void create(event.currentTarget);
          }}
        >
          <p className="text-sm text-slate-600">
            自动生成课程目标自评、教学质量五级量表和开放题，发布前可逐题审核。本问卷明确不计入课程成绩。
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-800">
                目标班级
                <FieldRequirement />
              </span>
              <select
                className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                name="classroomId"
                defaultValue={
                  classroomFilter ||
                  initialClassroomId ||
                  classrooms[0]?.id ||
                  ""
                }
                required
              >
                <option value="">请选择</option>
                {classrooms.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-800">
                收集模式
                <FieldRequirement />
              </span>
              <select
                className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                defaultValue="ANONYMOUS"
                name="mode"
              >
                <option value="ANONYMOUS">匿名（推荐）</option>
                <option value="IDENTIFIED">实名</option>
              </select>
            </label>
            <label className="space-y-1 text-sm md:col-span-2">
              <span className="font-medium text-slate-800">
                问卷名称
                <FieldRequirement />
              </span>
              <input
                className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                defaultValue={defaultTitle}
                name="title"
                required
              />
            </label>
            <label className="space-y-1 text-sm md:col-span-2">
              <span className="font-medium text-slate-800">说明</span>
              <textarea
                className="min-h-20 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                defaultValue="用于课程目标达成自评和教学持续改进，不计入课程成绩。"
                name="description"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-800">
                开放时间
                <FieldRequirement />
              </span>
              <input
                className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                defaultValue={defaults.opensAt}
                name="opensAt"
                type="datetime-local"
                required
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-800">
                截止时间
                <FieldRequirement />
              </span>
              <input
                className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                defaultValue={defaults.dueAt}
                name="dueAt"
                type="datetime-local"
                required
              />
            </label>
          </div>
          {error ? (
            <p
              className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
              role="alert"
            >
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              className="tt-btn-line"
              disabled={busy}
              onClick={() => setCreateOpen(false)}
              type="button"
            >
              取消
            </button>
            <button
              className="tt-btn disabled:opacity-50"
              disabled={busy || classrooms.length === 0}
              type="submit"
            >
              {busy ? "正在生成…" : "生成草稿"}
            </button>
          </div>
          {busy ? (
            <TaskProgressStrip
              className="sl-fade-slide"
              hint="正在依据正式教学大纲与课程目标生成结课问卷草稿…"
              label="正在生成结课问卷草稿…"
              tone="brand"
            />
          ) : null}
        </form>
      </EditorDialog>
    </div>
  );
}
