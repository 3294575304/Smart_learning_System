"use client";

import {
  ArrowUpRight,
  Check,
  Grid2x2,
  Info,
  ListChecks,
  RefreshCw,
  Search,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { requestApi } from "@/components/courses/request-api";
import { Panel } from "@/components/ui/panel";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import type { CourseObjectiveMap } from "@/services/learner-profiles/concept-objectives";

type ViewMode = "matrix" | "by-objective";
type StatusFilter = "ALL" | "UNASSIGNED" | "DERIVED" | "MULTI";

const quietButton =
  "inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-ink-body transition-colors hover:bg-muted disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700";

export function CourseObjectiveMapWorkspace({
  courseId,
  initialMap,
  initialShowPreview = false,
}: {
  courseId: string;
  initialMap: CourseObjectiveMap;
  initialShowPreview?: boolean;
}) {
  const [map, setMap] = useState<CourseObjectiveMap>(initialMap);
  const [mode, setMode] = useState<ViewMode>("matrix");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [chapterFilter, setChapterFilter] = useState<string>("ALL");
  const [search, setSearch] = useState("");
  const [showDiffPreview, setShowDiffPreview] = useState(initialShowPreview);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const courseBase = `/teacher/courses/${courseId}`;
  const preview = map.preview;
  const diffCount = preview
    ? preview.additions.length +
      preview.updates.length +
      preview.removals.length
    : 0;

  const dominantObjective =
    map.objectives.length > 1 && map.taggedQuestionCount > 0
      ? map.objectives.find(
          (objective) =>
            objective.taggedQuestionCount / map.taggedQuestionCount > 0.7,
        )
      : undefined;

  async function mutateObjectiveMap(
    key: string,
    payload: Record<string, unknown>,
    successMessage: string,
  ) {
    setBusyKey(key);
    setError(null);
    setNotice(null);
    const result = await requestApi<CourseObjectiveMap>(
      `/api/teacher/courses/${courseId}/objective-map`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    setBusyKey(null);
    if (!result.success) {
      setError(result.error);
      return false;
    }
    setMap(result.data);
    setNotice(successMessage);
    return true;
  }

  function handleCellClick(
    conceptId: string,
    conceptCode: string,
    objectiveCode: string,
    existing?: { source: string; needsReview: boolean },
  ) {
    const isConfirmed = existing?.source === "MANUAL" && !existing?.needsReview;
    const action = isConfirmed ? "remove" : "confirm";
    const msg = isConfirmed
      ? `已移除 ${conceptCode} → ${objectiveCode}`
      : existing
        ? `已确认 ${conceptCode} → ${objectiveCode}（实时同步至图谱与学生端）`
        : `已手动指定 ${conceptCode} → ${objectiveCode}（重算不会覆盖）`;
    void mutateObjectiveMap(
      `cell:${conceptId}:${objectiveCode}`,
      { operation: "set", conceptId, objectiveCode, action },
      msg,
    );
  }

  function handleBatchChapter(
    chapterTitle: string,
    chapterConceptIds: string[],
    objectiveCode: string,
    allConfirmed: boolean,
  ) {
    const action = allConfirmed ? "remove" : "confirm";
    const msg = allConfirmed
      ? `已移除「${chapterTitle}」整章的 ${objectiveCode} 关联`
      : `已将「${chapterTitle}」下 ${chapterConceptIds.length} 个知识点确认归属 ${objectiveCode}`;
    void mutateObjectiveMap(
      `batch:${chapterTitle}:${objectiveCode}`,
      {
        operation: "batch",
        conceptIds: chapterConceptIds,
        objectiveCode,
        action,
      },
      msg,
    );
  }

  async function handleConfirmDerived(objectiveCode?: string) {
    await mutateObjectiveMap(
      `confirm-derived:${objectiveCode ?? "all"}`,
      {
        operation: "confirm-derived",
        objectiveCode,
        reviewVersion: map.reviewVersion ?? undefined,
      },
      objectiveCode
        ? `已确认 ${objectiveCode} 下的全部自动推断映射`
        : "已确认全课程全部自动推断映射，已同步至图谱与学生端",
    );
  }

  async function handleApplyRederive() {
    if (!preview) return;
    const ok = await mutateObjectiveMap(
      "rederive",
      { operation: "rederive", token: preview.token },
      "已按当前正式图谱与题库更新自动推断映射（保留教师已确认记录）",
    );
    if (ok) setShowDiffPreview(false);
  }

  const filteredConcepts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return map.concepts.filter((concept) => {
      if (chapterFilter !== "ALL" && concept.chapterKey !== chapterFilter) {
        return false;
      }
      if (
        q &&
        !(
          concept.code.toLowerCase().includes(q) ||
          concept.name.toLowerCase().includes(q) ||
          concept.chapterTitle.toLowerCase().includes(q)
        )
      ) {
        return false;
      }
      if (statusFilter === "UNASSIGNED") return concept.links.length === 0;
      if (statusFilter === "DERIVED") {
        return concept.links.some(
          (link) => link.source === "DERIVED" || link.needsReview,
        );
      }
      if (statusFilter === "MULTI") return concept.links.length > 1;
      return true;
    });
  }, [map.concepts, chapterFilter, search, statusFilter]);

  const groupedByChapter = useMemo(() => {
    const groups = new Map<
      string,
      { key: string; title: string; items: typeof filteredConcepts }
    >();
    for (const concept of filteredConcepts) {
      const group = groups.get(concept.chapterKey) ?? {
        key: concept.chapterKey,
        title: concept.chapterTitle,
        items: [],
      };
      group.items.push(concept);
      groups.set(concept.chapterKey, group);
    }
    return [...groups.values()];
  }, [filteredConcepts]);

  const statusCounts = useMemo(() => {
    let unassigned = 0;
    let derived = 0;
    let multi = 0;
    for (const concept of map.concepts) {
      if (concept.links.length === 0) unassigned += 1;
      if (
        concept.links.some(
          (link) => link.source === "DERIVED" || link.needsReview,
        )
      ) {
        derived += 1;
      }
      if (concept.links.length > 1) multi += 1;
    }
    return {
      all: map.concepts.length,
      unassigned,
      derived,
      multi,
    };
  }, [map.concepts]);

  const coveragePct =
    map.summary.conceptCount > 0
      ? Math.round(
          (map.summary.mappedConceptCount / map.summary.conceptCount) * 100,
        )
      : 0;

  if (map.objectives.length === 0) {
    return (
      <Panel>
        <p className="text-ink-body text-sm">
          当前课程还没有正式大纲目标。请先在
          <Link
            className="mx-1 text-sky-700 underline-offset-4 hover:underline"
            href={`${courseBase}/syllabus`}
          >
            教学大纲
          </Link>
          中发布正式版本。
        </p>
      </Panel>
    );
  }

  if (!map.preview || map.summary.conceptCount === 0) {
    return (
      <Panel>
        <p className="text-ink-body text-sm">
          当前课程暂无正式知识图谱（或图谱中尚无知识点）。请先发布
          <Link
            className="mx-1 text-sky-700 underline-offset-4 hover:underline"
            href={`${courseBase}/knowledge-graph`}
          >
            知识图谱
          </Link>
          ，再维护知识点与课程目标的映射。
        </p>
      </Panel>
    );
  }

  return (
    <div className="space-y-4">
      {/* 4 张准确 KPI 卡 */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="border-line bg-card rounded-xl border p-4 shadow-[var(--shadow-card)]">
          <p className="text-ink-soft text-xs font-medium">知识点映射覆盖率</p>
          <p className="mt-1 text-2xl font-bold text-sky-700 tabular-nums">
            {map.summary.mappedConceptCount}
            <span className="text-ink-soft ml-1 text-sm font-medium">
              / {map.summary.conceptCount}（{coveragePct}%）
            </span>
          </p>
          <p className="text-ink-soft mt-1 text-xs">
            至少关联 1 个当前大纲 OBJ（共 {map.objectives.length} 个目标）
          </p>
        </div>

        <div className="border-line bg-card rounded-xl border p-4 shadow-[var(--shadow-card)]">
          <p className="text-ink-soft text-xs font-medium">教师已确认映射</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">
            {map.summary.confirmedLinkCount}
            <span className="text-ink-soft ml-1 text-sm font-medium">条</span>
          </p>
          <p className="text-ink-soft mt-1 text-xs">
            已同步至图谱与学生端，自动重算永不覆盖
          </p>
        </div>

        <div className="border-line bg-card rounded-xl border p-4 shadow-[var(--shadow-card)]">
          <p className="text-ink-soft text-xs font-medium">待确认自动推断</p>
          <p className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">
            {map.summary.derivedLinkCount}
            <span className="text-ink-soft ml-1 text-sm font-medium">条</span>
          </p>
          <p className="text-ink-soft mt-1 text-xs">
            随绑题/改目标自动刷新，确认后对学生可见
          </p>
        </div>

        <div className="border-line bg-card rounded-xl border p-4 shadow-[var(--shadow-card)]">
          <p className="text-ink-soft text-xs font-medium">未归属知识点</p>
          <p
            className={`mt-1 text-2xl font-bold tabular-nums ${
              map.summary.unmappedConceptCount > 0
                ? "text-rose-700"
                : "text-emerald-700"
            }`}
          >
            {map.summary.unmappedConceptCount}
            <span className="text-ink-soft ml-1 text-sm font-medium">个</span>
          </p>
          <p className="text-ink-soft mt-1 text-xs">
            0~1 题或未标 OBJ 的知识点可在下方直接手选
          </p>
        </div>
      </div>

      {/* 顶部快捷操作条 + 折叠口径说明 */}
      <div className="border-line bg-card flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center gap-2">
          {map.summary.derivedLinkCount > 0 ? (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => void handleConfirmDerived()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 disabled:opacity-50"
            >
              <Check aria-hidden="true" className="size-3.5" />
              确认全部推断（{map.summary.derivedLinkCount}）
            </button>
          ) : null}
          <button
            type="button"
            disabled={busyKey !== null}
            onClick={() => setShowDiffPreview((prev) => !prev)}
            className={
              diffCount > 0
                ? "inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:opacity-50"
                : quietButton
            }
          >
            <RefreshCw aria-hidden="true" className="size-3.5" />
            {diffCount > 0
              ? `检查推断差异（${diffCount} 项可更新）`
              : "查看推断校验"}
          </button>
          {map.taggedQuestionCount > 0 ? (
            <span className="text-ink-soft text-xs">
              当前大纲已标注 {map.taggedQuestionCount} 道题
              {map.multiTargetQuestionCount > 0
                ? `（含 ${map.multiTargetQuestionCount} 道多目标题）`
                : ""}
            </span>
          ) : null}
        </div>
        <details className="text-xs">
          <summary className="inline-flex cursor-pointer items-center gap-1 font-medium text-sky-800 hover:underline">
            <Info aria-hidden="true" className="size-3.5" />
            推断规则与口径说明
          </summary>
          <div className="border-line bg-muted/40 text-ink-body mt-2 max-w-2xl space-y-1.5 rounded-lg border p-3 leading-5">
            <p>
              <strong>自动推断：</strong>
              某知识点下至少 2 道有效题服务同一课程目标且占比 ≥ 50%
              时生成「自动推断」候选；绑题、修改题目目标或发布新图谱时系统自动刷新推断。
            </p>
            <p>
              <strong>教师确认与手动指定：</strong>
              点击矩阵单元格可直接确认推断或手动指定目标（转为「已确认」），后续自动重算绝不覆盖。
            </p>
            <p>
              <strong>生效范围：</strong>
              仅教师已确认映射用于学生端「按目标查看掌握度」；知识图谱详情与内容覆盖检查实时同步该映射；课程目标达成度仍由考核方案分项权重确定性计算。
            </p>
          </div>
        </details>
      </div>

      {dominantObjective ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-900">
          提示：{dominantObjective.code} 命中了{" "}
          {Math.round(
            (dominantObjective.taggedQuestionCount / map.taggedQuestionCount) *
              100,
          )}
          % 的已标注题目，建议核对其他课程目标的题量与标注依据。
        </p>
      ) : null}

      {notice ? (
        <p
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800"
        >
          {notice}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-800"
        >
          {error}
        </p>
      ) : null}

      {/* 页内 3 色差异预览面板 */}
      {showDiffPreview && preview ? (
        <Panel className="border-amber-200 bg-amber-50/30">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-ink text-sm font-semibold">
                重新推断差异预览（大纲 v{map.syllabusVersion ?? "—"} · 图谱 v
                {map.graphVersion ?? "—"}）
              </h3>
              <p className="text-ink-soft mt-0.5 text-xs">
                仅同步自动推断记录，教师已确认或手动指定的映射完整保留。
                {preview.historicalManualCount > 0
                  ? ` 另有 ${preview.historicalManualCount} 条旧版大纲确认记录保留为待复核。`
                  : ""}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className={quietButton}
                onClick={() => setShowDiffPreview(false)}
              >
                收起
              </button>
              {diffCount > 0 ? (
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => void handleApplyRederive()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#0369a1] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#075985] disabled:opacity-50"
                >
                  确认应用 {diffCount} 项更新
                </button>
              ) : null}
            </div>
          </div>

          {diffCount === 0 ? (
            <p className="mt-3 text-xs text-emerald-700">
              当前自动推断结果已与最新题库共现完全一致，无需额外同步。
            </p>
          ) : (
            <div className="mt-3 grid gap-3 md:grid-cols-3">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs">
                <p className="font-semibold text-emerald-900">
                  + 新增候选（{preview.additions.length}）
                </p>
                {preview.additions.length ? (
                  <ul className="mt-1.5 space-y-1 text-emerald-900/90">
                    {preview.additions.map((item) => (
                      <li key={`${item.conceptId}:${item.objectiveCode}`}>
                        {item.name} → <strong>{item.objectiveCode}</strong>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-ink-soft mt-1.5">无新增</p>
                )}
              </div>
              <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 text-xs">
                <p className="font-semibold text-sky-900">
                  ↻ 支持率更新（{preview.updates.length}）
                </p>
                {preview.updates.length ? (
                  <ul className="mt-1.5 space-y-1 text-sky-900/90">
                    {preview.updates.map((item) => (
                      <li key={`${item.conceptId}:${item.objectiveCode}`}>
                        {item.name} → <strong>{item.objectiveCode}</strong>（
                        {Math.round(item.share * 100)}%）
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-ink-soft mt-1.5">无更新</p>
                )}
              </div>
              <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-xs">
                <p className="font-semibold text-rose-900">
                  − 不再满足阈值（{preview.removals.length}）
                </p>
                {preview.removals.length ? (
                  <ul className="mt-1.5 space-y-1 text-rose-900/90">
                    {preview.removals.map((item) => (
                      <li key={`${item.conceptId}:${item.objectiveCode}`}>
                        {item.name} · {item.objectiveCode}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-ink-soft mt-1.5">无移除</p>
                )}
              </div>
            </div>
          )}
        </Panel>
      ) : null}

      {/* 主工作区：双视图 + 筛选 */}
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setMode("matrix")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                mode === "matrix"
                  ? "bg-white text-sky-800 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Grid2x2 aria-hidden="true" className="size-3.5" />
              章节 × OBJ 矩阵
            </button>
            <button
              type="button"
              onClick={() => setMode("by-objective")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                mode === "by-objective"
                  ? "bg-white text-sky-800 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <ListChecks aria-hidden="true" className="size-3.5" />
              按课程目标查看
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="按章节筛选知识点"
              className="border-line bg-card min-h-9 rounded-lg border px-2.5 py-1.5 text-xs text-slate-900"
              value={chapterFilter}
              onChange={(event) => setChapterFilter(event.target.value)}
            >
              <option value="ALL">全部章节（{map.chapters.length} 章）</option>
              {map.chapters.map((chapter) => (
                <option key={chapter.key} value={chapter.key}>
                  {chapter.title}（{chapter.conceptCount}）
                </option>
              ))}
            </select>
            <label className="border-line bg-card flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs">
              <Search aria-hidden="true" className="size-3.5 text-slate-400" />
              <input
                aria-label="搜索知识点"
                className="w-40 bg-transparent outline-none"
                placeholder="搜索编码或名称"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
          </div>
        </div>

        {/* 状态筛选胶囊 */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {(
            [
              { key: "ALL", label: "全部知识点", count: statusCounts.all },
              {
                key: "UNASSIGNED",
                label: "未归属",
                count: statusCounts.unassigned,
              },
              {
                key: "DERIVED",
                label: "待确认推断",
                count: statusCounts.derived,
              },
              {
                key: "MULTI",
                label: "多目标重叠",
                count: statusCounts.multi,
              },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setStatusFilter(item.key)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                statusFilter === item.key
                  ? "border-[#0369a1] bg-[#0369a1] text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {item.label}（{item.count}）
            </button>
          ))}
        </div>

        {mode === "matrix" ? (
          <div className="mt-4">
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50">
                    <th className="w-[38%] px-3 py-2.5 font-semibold text-slate-700">
                      章节与知识点
                    </th>
                    {map.objectives.map((objective) => (
                      <th
                        key={objective.code}
                        className="px-2 py-2.5 text-center font-semibold text-slate-700"
                        title={objective.description || objective.title}
                      >
                        <div className="font-mono text-xs text-slate-900">
                          {objective.code}
                        </div>
                        <div className="mt-0.5 line-clamp-1 text-[11px] font-normal text-slate-500">
                          {objective.title}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {groupedByChapter.length === 0 ? (
                    <tr>
                      <td
                        colSpan={map.objectives.length + 1}
                        className="text-ink-soft px-4 py-8 text-center text-sm"
                      >
                        当前筛选条件下暂无知识点。
                      </td>
                    </tr>
                  ) : (
                    groupedByChapter.map((group) => {
                      const groupConceptIds = group.items.map(
                        (item) => item.conceptId,
                      );
                      return [
                        <tr
                          key={`ch-${group.key}`}
                          className="border-y border-slate-200 bg-slate-100/80"
                        >
                          <td className="px-3 py-2 font-semibold text-slate-900">
                            {group.title}
                            <span className="ml-1.5 font-normal text-slate-500">
                              （{group.items.length} 个知识点）
                            </span>
                          </td>
                          {map.objectives.map((objective) => {
                            const allConfirmed =
                              group.items.length > 0 &&
                              group.items.every((item) =>
                                item.links.some(
                                  (link) =>
                                    link.objectiveCode === objective.code &&
                                    link.source === "MANUAL" &&
                                    !link.needsReview,
                                ),
                              );
                            const batchKey = `batch:${group.title}:${objective.code}`;
                            return (
                              <td
                                key={objective.code}
                                className="px-2 py-1.5 text-center"
                              >
                                <button
                                  type="button"
                                  disabled={busyKey !== null}
                                  onClick={() =>
                                    handleBatchChapter(
                                      group.title,
                                      groupConceptIds,
                                      objective.code,
                                      allConfirmed,
                                    )
                                  }
                                  className={`rounded border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                                    allConfirmed
                                      ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                                      : "border-slate-300 bg-white text-slate-600 hover:border-sky-400 hover:text-sky-800"
                                  }`}
                                >
                                  {busyKey === batchKey
                                    ? "处理中…"
                                    : allConfirmed
                                      ? `取消整章 ${objective.code}`
                                      : `整章设 ${objective.code}`}
                                </button>
                              </td>
                            );
                          })}
                        </tr>,
                        ...group.items.map((concept) => {
                          const linkByCode = new Map(
                            concept.links.map((link) => [
                              link.objectiveCode,
                              link,
                            ]),
                          );
                          return (
                            <tr
                              key={concept.conceptId}
                              className="border-b border-slate-100 hover:bg-slate-50/70"
                            >
                              <td className="px-3 py-2.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                                    {concept.code}
                                  </span>
                                  <span className="font-medium [overflow-wrap:anywhere] text-slate-900">
                                    {concept.name}
                                  </span>
                                  {concept.links.length === 0 ? (
                                    <span className="rounded-full border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700">
                                      未归属
                                    </span>
                                  ) : concept.links.length > 1 ? (
                                    <span className="rounded-full border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[10px] font-medium text-violet-700">
                                      多目标 ({concept.links.length})
                                    </span>
                                  ) : null}
                                </div>
                                <p className="text-ink-soft mt-0.5 text-[11px]">
                                  {concept.questionCount > 0
                                    ? `已绑 ${concept.questionCount} 道有效题`
                                    : "0 道题（可直接手动指定目标）"}
                                </p>
                              </td>
                              {map.objectives.map((objective) => {
                                const link = linkByCode.get(objective.code);
                                const cellKey = `cell:${concept.conceptId}:${objective.code}`;
                                const isManual =
                                  link?.source === "MANUAL" &&
                                  !link?.needsReview;
                                return (
                                  <td
                                    key={objective.code}
                                    className="px-2 py-2 text-center"
                                  >
                                    <button
                                      type="button"
                                      disabled={busyKey !== null}
                                      onClick={() =>
                                        handleCellClick(
                                          concept.conceptId,
                                          concept.code,
                                          objective.code,
                                          link,
                                        )
                                      }
                                      className={`inline-flex min-h-9 w-full flex-col items-center justify-center rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                                        isManual
                                          ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                                          : link
                                            ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                            : "border-dashed border-slate-300 bg-white text-slate-400 hover:border-sky-400 hover:bg-sky-50 hover:text-sky-700"
                                      }`}
                                    >
                                      {busyKey === cellKey ? (
                                        <span>…</span>
                                      ) : isManual ? (
                                        <>
                                          <span>✓ 已确认</span>
                                          {link.support > 0 ? (
                                            <span className="text-[10px] font-normal opacity-80">
                                              {Math.round(link.support * 100)}%
                                            </span>
                                          ) : null}
                                        </>
                                      ) : link ? (
                                        <>
                                          <span>
                                            {link.needsReview
                                              ? "旧版待复核"
                                              : "待确认"}
                                          </span>
                                          {link.support > 0 ? (
                                            <span className="text-[10px] font-normal opacity-80">
                                              支持率{" "}
                                              {Math.round(link.support * 100)}%
                                            </span>
                                          ) : null}
                                        </>
                                      ) : (
                                        <span>+</span>
                                      )}
                                    </button>
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        }),
                      ];
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="text-ink-soft mt-3 flex flex-wrap items-center gap-3 text-xs">
              <span>图例：</span>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-800">
                ✓ 已确认（点击可移除）
              </span>
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">
                待确认推断（点击即确认）
              </span>
              <span className="rounded-full border border-dashed border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-600">
                + 未关联（点击手动指定）
              </span>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {map.objectives.map((objective) => {
              const filteredIds = new Set(
                filteredConcepts.map((item) => item.conceptId),
              );
              const visibleLinks = objective.links.filter((link) =>
                filteredIds.has(link.conceptId),
              );
              return (
                <div
                  key={objective.code}
                  className="border-line rounded-xl border bg-white p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 font-mono text-xs font-semibold text-violet-800">
                          {objective.code}
                        </span>
                        <h3 className="text-ink text-sm font-semibold">
                          {objective.title}
                        </h3>
                      </div>
                      {objective.description ? (
                        <p className="text-ink-soft mt-1 text-xs leading-5">
                          {objective.description}
                        </p>
                      ) : null}
                      <p className="text-ink-soft mt-1.5 text-xs">
                        关联 {objective.confirmedCount + objective.derivedCount}{" "}
                        个知识点（已确认 {objective.confirmedCount} · 自动推断{" "}
                        {objective.derivedCount}） ·{" "}
                        {objective.taggedQuestionCount} 道已标注题
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {objective.derivedCount > 0 ? (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() =>
                            void handleConfirmDerived(objective.code)
                          }
                          className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                        >
                          确认该目标（{objective.derivedCount}）
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className={quietButton}
                        onClick={() => setMode("matrix")}
                      >
                        + 从矩阵添加
                      </button>
                      <Link
                        className={quietButton}
                        href={withTeacherReturnOrigin(
                          `/teacher/questions?courseId=${encodeURIComponent(courseId)}&objectiveCode=${encodeURIComponent(objective.code)}`,
                          {
                            type: "course-subpage",
                            courseId,
                            subpage: "objective-map",
                          },
                        )}
                      >
                        该目标的题目
                        <ArrowUpRight aria-hidden="true" className="size-3.5" />
                      </Link>
                    </div>
                  </div>
                  {visibleLinks.length ? (
                    <ul className="mt-2 divide-y divide-slate-100">
                      {visibleLinks.map((link) => {
                        const isManual =
                          link.source === "MANUAL" && !link.needsReview;
                        const pct = Math.round(link.support * 100);
                        return (
                          <li
                            key={link.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                          >
                            <div className="min-w-0 flex-1 text-sm">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                                  {link.code}
                                </span>
                                <span className="font-medium [overflow-wrap:anywhere] text-slate-900">
                                  {link.name}
                                </span>
                                <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-600">
                                  {link.chapterTitle}
                                </span>
                              </div>
                              <div className="text-ink-soft mt-1 flex flex-wrap items-center gap-2 text-xs">
                                <span>{link.questionCount} 道题</span>
                                <span>·</span>
                                <span>
                                  {link.questionCount > 0
                                    ? `题目支持率 ${pct}%`
                                    : "手动指定"}
                                </span>
                                {link.questionCount > 0 ? (
                                  <span className="inline-block h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
                                    <span
                                      className="block h-full rounded-full bg-sky-600"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </span>
                                ) : null}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                  isManual
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                    : "border-amber-200 bg-amber-50 text-amber-800"
                                }`}
                              >
                                {link.needsReview
                                  ? "旧版待复核"
                                  : isManual
                                    ? "已确认"
                                    : "自动推断"}
                              </span>
                              <button
                                type="button"
                                disabled={busyKey !== null}
                                onClick={() =>
                                  handleCellClick(
                                    link.conceptId,
                                    link.code,
                                    objective.code,
                                    link,
                                  )
                                }
                                className={quietButton}
                              >
                                {isManual ? "移除" : "确认"}
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="text-ink-soft mt-3 text-xs">
                      当前筛选条件下该目标暂无关联知识点，可切换「章节 × OBJ
                      矩阵」手动勾选或等待绑题后自动推断。
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}
