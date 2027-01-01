"use client";

import {
  ChevronDown,
  Loader2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import React, { useEffect, useId, useState } from "react";
import { workspaceNavigationEvent } from "@/lib/workspace-navigation-feedback";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";

import type { QuestionListQuery } from "@/services/questions/schemas";

interface QuestionFiltersProps {
  query: QuestionListQuery;
  legacyScopeLabel?: string;
  typeCounts?: Partial<Record<string, number>>;
  onNavigate?: (href: string) => void;
  loading?: boolean;
  courses: Array<{
    id: string;
    courseIds: string[];
    name: string;
    term: string;
    courseNo: string;
    classrooms: string[];
    concepts: Array<{
      conceptId: string;
      code: string;
      name: string;
      chapterName?: string;
    }>;
    objectives: Array<{ code: string; title: string }>;
  }>;
}

type FilterName =
  | "keyword"
  | "courseId"
  | "type"
  | "origin"
  | "status"
  | "courseConceptId"
  | "objectiveCode"
  | "defaultObjectiveKind";

export function getQuestionFilterHref(
  query: QuestionListQuery,
  currentParams: URLSearchParams,
  change?: { name: FilterName; value: string; keyword: string },
) {
  const params = new URLSearchParams({ view: "manage" });
  if (change) {
    const { name, value, keyword } = change;
    params.set("pageSize", String(query.pageSize));
    if (keyword.trim()) params.set("keyword", keyword.trim());
    if (query.type) params.set("type", query.type);
    if (query.origin) params.set("origin", query.origin);
    if (query.status) params.set("status", query.status);
    if (query.defaultObjectiveKind)
      params.set("defaultObjectiveKind", query.defaultObjectiveKind);
    if (query.objectiveCode) params.set("objectiveCode", query.objectiveCode);
    if (query.courseId) params.set("courseId", query.courseId);
    if (query.categoryId && !query.courseId)
      params.set("categoryId", query.categoryId);
    if (query.courseConceptId)
      params.set("courseConceptId", query.courseConceptId);
    if (query.knowledgePointId)
      params.set("knowledgePointId", query.knowledgePointId);
    if (value) params.set(name, value);
    else params.delete(name);

    if (name === "courseId") {
      params.delete("courseConceptId");
      params.delete("knowledgePointId");
      params.delete("objectiveCode");
      params.delete("defaultObjectiveKind");
      params.delete("categoryId");
    }
    params.set("page", "1");
  }
  for (const key of [
    "from",
    "fromCourseId",
    "fromClassroomId",
    "section",
    "analyticsTab",
  ]) {
    const value = currentParams.get(key);
    if (value) params.set(key, value);
  }
  const search = params.toString();
  return `/teacher/questions?${search}`;
}

export function QuestionFilters({
  query,
  courses,
  legacyScopeLabel,
  typeCounts,
  onNavigate,
  loading = false,
}: QuestionFiltersProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchKey = searchParams?.toString() ?? "";
  const [navigating, setNavigating] = useState(false);
  const [optimistic, setOptimistic] = useState<
    Partial<Record<FilterName, string>>
  >({});
  const totalTypeCount = typeCounts
    ? Object.values(typeCounts).reduce<number>(
        (sum, count) => sum + (count ?? 0),
        0,
      )
    : null;
  const [keyword, setKeyword] = useState(query.keyword ?? "");
  useEffect(() => {
    setKeyword(query.keyword ?? "");
    setOptimistic({});
    setNavigating(false);
  }, [
    searchKey,
    query.origin,
    query.keyword,
    query.type,
    query.courseId,
    query.status,
    query.courseConceptId,
    query.objectiveCode,
    query.defaultObjectiveKind,
  ]);
  const advancedFilterCount = [
    query.origin,
    query.status,
    query.courseConceptId,
    query.defaultObjectiveKind,
    query.objectiveCode,
  ].filter(Boolean).length;
  const hasAdvancedFilters = advancedFilterCount > 0;
  const [advancedOpen, setAdvancedOpen] = useState(hasAdvancedFilters);
  useEffect(() => {
    if (hasAdvancedFilters) setAdvancedOpen(true);
  }, [hasAdvancedFilters]);
  const advancedId = useId();
  const hasFilters = Boolean(
    keyword.trim() ||
    query.keyword ||
    query.categoryId ||
    query.type ||
    query.courseId ||
    query.knowledgePointId ||
    advancedFilterCount,
  );
  const effectiveType =
    optimistic.type !== undefined ? optimistic.type : (query.type ?? "");
  const effectiveCourseId =
    optimistic.courseId !== undefined
      ? optimistic.courseId
      : (query.courseId ?? "");
  const effectiveStatus =
    optimistic.status !== undefined ? optimistic.status : (query.status ?? "");
  const effectiveConceptId =
    optimistic.courseConceptId !== undefined
      ? optimistic.courseConceptId
      : (query.courseConceptId ?? "");
  const effectiveObjectiveCode =
    optimistic.objectiveCode !== undefined
      ? optimistic.objectiveCode
      : (query.objectiveCode ?? "");
  const effectiveObjectiveKind =
    optimistic.defaultObjectiveKind !== undefined
      ? optimistic.defaultObjectiveKind
      : (query.defaultObjectiveKind ?? "");

  const selectedCourse = courses.find((course) =>
    course.courseIds.includes(effectiveCourseId),
  );
  const conceptGroups = new Map<
    string,
    NonNullable<typeof selectedCourse>["concepts"]
  >();
  for (const concept of selectedCourse?.concepts ?? []) {
    const chapter = concept.chapterName ?? "课程知识点";
    conceptGroups.set(chapter, [
      ...(conceptGroups.get(chapter) ?? []),
      concept,
    ]);
  }

  function navigate(change?: Parameters<typeof getQuestionFilterHref>[2]) {
    const href = getQuestionFilterHref(
      query,
      new URLSearchParams(window.location.search),
      change,
    );
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (href === currentFull) return;
    if (onNavigate) {
      onNavigate(href);
      return;
    }
    setNavigating(true);
    window.dispatchEvent(
      new CustomEvent(workspaceNavigationEvent, { detail: href }),
    );
    router.replace(href, { scroll: false });
  }

  function update(name: FilterName, value: string) {
    setOptimistic((prev) => ({
      ...prev,
      [name]: value,
      ...(name === "courseId"
        ? {
            courseConceptId: "",
            objectiveCode: "",
            defaultObjectiveKind: "",
          }
        : {}),
    }));
    navigate({ name, value, keyword: name === "keyword" ? value : keyword });
  }

  const activeType = effectiveType;

  function clearKeyword() {
    setKeyword("");
    if (query.keyword) update("keyword", "");
  }

  function submitSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    update("keyword", keyword.trim());
  }

  function resetAll() {
    setAdvancedOpen(false);
    navigate();
  }

  const courseSelectEmpty = courses.length === 0 && !selectedCourse;

  return (
    <fieldset aria-label="题库搜索与筛选" className="min-w-0 space-y-2.5">
      <div className="tt-fbar-card">
        <div className="tt-fbar">
          <SegmentedTabs
            ariaLabel="题型快捷筛选"
            items={[
              { value: "", label: "全部", count: totalTypeCount },
              {
                value: "SINGLE_CHOICE",
                label: "单选",
                count: typeCounts?.SINGLE_CHOICE ?? null,
              },
              {
                value: "MULTIPLE_CHOICE",
                label: "多选",
                count: typeCounts?.MULTIPLE_CHOICE ?? null,
              },
              {
                value: "TRUE_FALSE",
                label: "判断",
                count: typeCounts?.TRUE_FALSE ?? null,
              },
              {
                value: "FILL_BLANK",
                label: "填空",
                count: typeCounts?.FILL_BLANK ?? null,
              },
              {
                value: "SHORT_ANSWER",
                label: "简答",
                count: typeCounts?.SHORT_ANSWER ?? null,
              },
              {
                value: "PYTHON_PROGRAMMING",
                label: "编程",
                count: typeCounts?.PYTHON_PROGRAMMING ?? null,
              },
            ]}
            onChange={(next) => update("type", next)}
            size="sm"
            value={activeType}
          />

          <div className="ms-auto flex min-w-[min(100%,29rem)] flex-1 flex-wrap items-center justify-end gap-2">
            <form
              className="tt-search min-w-[min(100%,14rem)]! basis-full! sm:basis-60!"
              onSubmit={submitSearch}
              role="search"
            >
              <Search
                aria-hidden="true"
                className="size-3.5 shrink-0 text-slate-400"
              />
              <input
                aria-label="搜索题目"
                autoComplete="off"
                maxLength={120}
                onChange={(event) => setKeyword(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && keyword.length > 0) {
                    event.preventDefault();
                    clearKeyword();
                  }
                }}
                placeholder="搜索题干、知识点或标签..."
                type="search"
                value={keyword}
              />
              {keyword.length > 0 ? (
                <button
                  aria-label="清除搜索关键词"
                  className="shrink-0 rounded p-0.5 text-slate-400 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-slate-900"
                  onClick={clearKeyword}
                  type="button"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
              <button
                className="shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900"
                type="submit"
              >
                搜索
              </button>
            </form>
            <select
              aria-label="课程"
              className="max-w-full sm:max-w-52"
              disabled={courseSelectEmpty}
              value={selectedCourse?.id ?? ""}
              onChange={(event) => update("courseId", event.target.value)}
            >
              <option value="">
                {courseSelectEmpty ? "暂无可选课程" : "全部课程"}
              </option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.name}
                  {courses.filter((item) => item.name === course.name).length >
                  1
                    ? ` · ${course.term} · ${course.courseNo}`
                    : ""}
                </option>
              ))}
            </select>
            <button
              aria-controls={advancedId}
              aria-expanded={advancedOpen}
              className="tt-btn-line shrink-0"
              onClick={() => setAdvancedOpen((open) => !open)}
              type="button"
            >
              <SlidersHorizontal aria-hidden="true" className="size-3.5" />
              更多筛选{advancedFilterCount ? `（${advancedFilterCount}）` : ""}
              <ChevronDown
                aria-hidden="true"
                className={`size-3.5 transition-transform ${advancedOpen ? "rotate-180" : ""}`}
              />
            </button>
            {navigating || loading ? (
              <span
                aria-live="polite"
                className="inline-flex shrink-0 items-center gap-1.5 text-xs text-slate-400"
              >
                <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                筛选中
              </span>
            ) : null}
            {hasFilters ? (
              <button
                type="button"
                className="tt-btn-ghost shrink-0"
                onClick={resetAll}
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
                重置
              </button>
            ) : null}
          </div>
        </div>
        <div
          id={advancedId}
          aria-hidden={!advancedOpen}
          inert={!advancedOpen}
          className={`grid transition-[grid-template-rows,opacity] duration-250 ease-out motion-reduce:transition-none ${
            advancedOpen
              ? "grid-rows-[1fr] opacity-100"
              : "pointer-events-none grid-rows-[0fr] opacity-0"
          }`}
        >
          <div className="overflow-hidden">
            <div className="tt-fbar-extra">
              <div className="grid max-w-5xl gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="space-y-1">
                  <span className="text-xs font-medium text-slate-600">
                    题目来源
                  </span>
                  <select
                    aria-label="题目来源"
                    className="w-full rounded-md border px-3 py-2"
                    value={optimistic.origin ?? query.origin ?? ""}
                    onChange={(event) => update("origin", event.target.value)}
                  >
                    <option value="">全部来源</option>
                    <option value="AI">AI 生成与辅助</option>
                    <option value="MANUAL">非 AI 生成</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-medium text-slate-600">
                    题目状态
                  </span>
                  <select
                    aria-label="题目状态"
                    className="w-full rounded-md border px-3 py-2"
                    value={effectiveStatus}
                    onChange={(event) => update("status", event.target.value)}
                  >
                    <option value="">全部状态</option>
                    <option value="ACTIVE">使用中</option>
                    <option value="DRAFT">草稿 · 待配置</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-medium text-slate-600">
                    课程知识点
                  </span>
                  <select
                    className="w-full rounded-md border px-3 py-2"
                    value={effectiveConceptId}
                    disabled={!selectedCourse?.concepts.length}
                    onChange={(event) =>
                      update("courseConceptId", event.target.value)
                    }
                  >
                    <option value="">
                      {!query.courseId
                        ? "请先选择课程"
                        : !selectedCourse?.concepts.length
                          ? "暂无正式知识点"
                          : "该课程全部知识点"}
                    </option>
                    {[...conceptGroups].map(([chapter, concepts]) => (
                      <optgroup key={chapter} label={chapter}>
                        {concepts.map((concept) => (
                          <option
                            key={concept.conceptId}
                            value={concept.conceptId}
                          >
                            {concept.code} · {concept.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-medium text-slate-600">
                    课程目标
                  </span>
                  {selectedCourse?.objectives.length ? (
                    <select
                      className="w-full rounded-md border px-3 py-2"
                      value={effectiveObjectiveCode}
                      onChange={(event) =>
                        update("objectiveCode", event.target.value)
                      }
                    >
                      <option value="">全部课程目标</option>
                      {selectedCourse.objectives.map((objective) => (
                        <option key={objective.code} value={objective.code}>
                          {objective.code} · {objective.title}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      className="w-full rounded-md border px-3 py-2"
                      value={effectiveObjectiveKind}
                      onChange={(event) =>
                        update("defaultObjectiveKind", event.target.value)
                      }
                    >
                      <option value="">全部类型</option>
                      <option value="KNOWLEDGE">1 · 知识</option>
                      <option value="ABILITY">2 · 能力</option>
                      <option value="LITERACY">3 · 素养</option>
                    </select>
                  )}
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>
      <p className="tt-hint" role="status">
        {selectedCourse
          ? `${selectedCourse.courseNo} · ${selectedCourse.term} · ${selectedCourse.classrooms.length} 个关联班级；`
          : ""}
        {query.categoryId
          ? `当前范围：${legacyScopeLabel ?? "旧链接指定的题库"}。重置后可查看全部题目。`
          : courses.length === 0
            ? "暂无可筛选课程，可先创建课程；题型与通用目标仍可筛选。"
            : query.courseId && !selectedCourse?.concepts.length
              ? "该课程尚未发布正式知识图谱，暂不能按知识点筛选。"
              : query.courseId
                ? "包含课程、章节及知识点关联题目，可展开更多筛选。"
                : "包含未关联课程的题目，可按标题、题干或完整标签搜索。"}
      </p>
    </fieldset>
  );
}
