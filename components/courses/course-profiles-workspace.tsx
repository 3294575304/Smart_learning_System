"use client";

import { RefreshFeedback } from "@/components/ui/refresh-feedback";

import { RotateCcw, Search, Users, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";

import { PageIndex } from "@/components/dashboard/page-index";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { EmptyState } from "@/components/dashboard/empty-state";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { keepAnalyticsOrigin } from "@/lib/analytics-origin";
import { withClassroomQuery } from "@/lib/course-classroom";

const stateLabels: Record<string, string> = {
  NO_EVIDENCE: "无证据",
  INSUFFICIENT_EVIDENCE: "证据不足",
  CONCLUSIVE: "可形成结论",
};

const stateTones: Record<string, StatusTone> = {
  NO_EVIDENCE: "neutral",
  INSUFFICIENT_EVIDENCE: "warning",
  CONCLUSIVE: "success",
};

export interface CourseProfileListItem {
  student: {
    id: string;
    displayName: string | null;
    studentNo: string | null;
  };
  evidenceState: string;
  summary: string;
  conclusiveConceptCount: number;
  conclusiveAverageMastery: number | null;
  revisionNumber: number;
}

export function ProfileBackLink({
  href,
  label,
  followClassroom,
}: {
  href: string;
  label: string;
  followClassroom: boolean;
}) {
  const params = useSearchParams();
  const url = new URL(href, "https://local.invalid");
  if (followClassroom) {
    url.searchParams.delete("classroomId");
    const id = params.get("classroomId");
    if (id) url.searchParams.set("classroomId", id);
  }
  return (
    <TeacherBackLink href={url.pathname + url.search + url.hash}>
      {label}
    </TeacherBackLink>
  );
}

export function ProfileDirectory({
  directory,
  ...props
}: {
  directory: (CourseProfileListItem & { classroomIds: string[] })[];
  courseId: string;
  classrooms: Array<{ id: string; name: string }>;
  analyticsFrom?: string;
  analyticsSection?: string;
}) {
  const params = useSearchParams();
  const classroomId = params.get("classroomId") || undefined;
  const keyword = params.get("keyword")?.slice(0, 100) ?? "";
  const state = params.get("evidenceState") ?? "";
  const evidence = Object.hasOwn(stateLabels, state) ? state : "";
  const normalized = keyword.trim().toLocaleLowerCase();
  const rows = directory.filter(
    (item) =>
      (!classroomId || item.classroomIds.includes(classroomId)) &&
      (!evidence || item.evidenceState === evidence) &&
      (!normalized ||
        [item.student.displayName, item.student.studentNo].some((v) =>
          v?.toLocaleLowerCase().includes(normalized),
        )),
  );
  const pages = Math.max(1, Math.ceil(rows.length / 12));
  const requested = params.get("page") ?? "";
  const page = /^\d+$/.test(requested)
    ? Math.max(1, Math.min(pages, Number(requested)))
    : 1;
  return (
    <>
      <CourseProfilesListWorkspace
        {...props}
        local
        selectedClassroomId={classroomId}
        initialKeyword={keyword}
        initialEvidenceState={evidence}
        items={rows.slice((page - 1) * 12, page * 12)}
        totalCount={rows.length}
      />
      <div
        onClickCapture={(event) => {
          if (
            event.button ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            event.shiftKey
          )
            return;
          const link = (event.target as Element).closest("a");
          if (!link) return;
          event.preventDefault();
          window.history.pushState(null, "", link.href);
          document
            .querySelector('[data-guide-target="profiles-filterbar"]')
            ?.scrollIntoView({ block: "nearest" });
        }}
      >
        <PageIndex
          ariaLabel="学生画像分页"
          page={page}
          totalPages={pages}
          summary={`第 ${page} / ${pages} 页`}
          hrefForPage={(next) => {
            const query = new URLSearchParams(params);
            query.set("page", String(next));
            return "?" + query;
          }}
        />
      </div>
    </>
  );
}

export function CourseProfilesListWorkspace({
  local = false,
  courseId,
  classrooms,
  selectedClassroomId,
  initialKeyword = "",
  initialEvidenceState = "",
  totalCount,
  items,
  analyticsFrom,
  analyticsSection,
}: {
  courseId: string;
  classrooms: Array<{ id: string; name: string }>;
  local?: boolean;
  selectedClassroomId?: string;
  initialKeyword?: string;
  initialEvidenceState?: string;
  totalCount: number;
  items: CourseProfileListItem[];
  analyticsFrom?: string;
  analyticsSection?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [keyword, setKeyword] = useState(initialKeyword);
  const [evidenceState, setEvidenceState] = useState(initialEvidenceState);
  const firstDebounce = useRef(true);
  useEffect(() => {
    setEvidenceState(initialEvidenceState);
  }, [initialEvidenceState]);
  useEffect(() => {
    setKeyword(initialKeyword);
  }, [initialKeyword]);

  const navigateFilters = useCallback(
    (overrides: {
      classroomId?: string;
      keyword?: string;
      evidenceState?: string;
    }) => {
      const nextClassroomId =
        overrides.classroomId !== undefined
          ? overrides.classroomId
          : (selectedClassroomId ?? "");
      const nextKeyword =
        overrides.keyword !== undefined ? overrides.keyword : keyword.trim();
      const nextEvidenceState =
        overrides.evidenceState !== undefined
          ? overrides.evidenceState
          : evidenceState;
      const params = new URLSearchParams();
      if (nextClassroomId) params.set("classroomId", nextClassroomId);
      if (nextKeyword) params.set("keyword", nextKeyword);
      if (nextEvidenceState) params.set("evidenceState", nextEvidenceState);
      for (const key of [
        "from",
        "fromCourseId",
        "fromClassroomId",
        "section",
      ] as const) {
        const value = searchParams?.get(key);
        if (value) params.set(key, value);
      }
      const subpage = searchParams.get("fromSubpage");
      if (subpage) params.set("fromSubpage", subpage);
      if (local) {
        window.history.replaceState(
          null,
          "",
          window.location.pathname + (params.size ? "?" + params : ""),
        );
        return;
      }
      startTransition(() => {
        router.replace(
          params.size
            ? `/teacher/courses/${courseId}/profiles?${params.toString()}`
            : `/teacher/courses/${courseId}/profiles`,
          { scroll: false },
        );
      });
    },
    [
      courseId,
      local,
      evidenceState,
      keyword,
      router,
      searchParams,
      selectedClassroomId,
    ],
  );

  useEffect(() => {
    if (firstDebounce.current) {
      firstDebounce.current = false;
      return;
    }
    const trimmed = keyword.trim();
    if (trimmed === initialKeyword) return;
    const timer = setTimeout(() => {
      navigateFilters({ keyword: trimmed });
    }, 300);
    return () => clearTimeout(timer);
  }, [initialKeyword, keyword, navigateFilters]);

  const kpi = useMemo(() => {
    let conclusive = 0;
    let insufficient = 0;
    const scores: number[] = [];
    for (const item of items) {
      if (item.evidenceState === "CONCLUSIVE") conclusive += 1;
      else if (item.evidenceState === "INSUFFICIENT_EVIDENCE")
        insufficient += 1;
      if (typeof item.conclusiveAverageMastery === "number") {
        scores.push(item.conclusiveAverageMastery);
      }
    }
    const avg =
      scores.length > 0
        ? (scores.reduce((sum, v) => sum + v, 0) / scores.length).toFixed(1)
        : null;
    return { conclusive, insufficient, avg };
  }, [items]);

  const filteredItems = items;
  const hasActiveFilters = Boolean(keyword.trim() || evidenceState);

  function handleClassroomChange(nextClassroomId: string) {
    navigateFilters({ classroomId: nextClassroomId });
  }

  return (
    <div className="space-y-4">
      {items.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="bg-card rounded-xl border border-slate-200 px-4 py-3.5">
            <p className="text-xs text-slate-500">本页可形成结论</p>
            <p className="mt-1 text-2xl font-semibold text-emerald-700 tabular-nums">
              {kpi.conclusive} 人
            </p>
          </div>
          <div className="bg-card rounded-xl border border-slate-200 px-4 py-3.5">
            <p className="text-xs text-slate-500">本页证据不足</p>
            <p className="mt-1 text-2xl font-semibold text-amber-700 tabular-nums">
              {kpi.insufficient} 人
            </p>
          </div>
          <div className="bg-card rounded-xl border border-slate-200 px-4 py-3.5">
            <p className="text-xs text-slate-500">本页平均掌握度</p>
            <p className="mt-1 text-2xl font-semibold text-sky-700 tabular-nums">
              {kpi.avg !== null ? `${kpi.avg}%` : "—"}
            </p>
          </div>
        </div>
      ) : null}

      <form
        data-guide-target="profiles-filterbar"
        aria-busy={pending}
        aria-label="筛选学生画像"
        className="tt-fbar"
        onSubmit={(event) => event.preventDefault()}
      >
        <label className="text-sm">
          <span className="sr-only">班级范围</span>
          <select
            data-guide-target="profiles-classroom"
            aria-label="班级范围"
            className="max-w-full sm:max-w-56"
            onChange={(event) => handleClassroomChange(event.target.value)}
            value={selectedClassroomId ?? ""}
          >
            <option value="">全部班级</option>
            {classrooms.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>

        <label className="text-sm">
          <span className="sr-only">证据状态</span>
          <select
            data-guide-target="profiles-evidence"
            aria-label="按证据状态筛选"
            className="max-w-full sm:max-w-44"
            onChange={(event) => {
              const next = event.target.value;
              setEvidenceState(next);
              navigateFilters({ evidenceState: next });
            }}
            value={evidenceState}
          >
            <option value="">全部证据状态</option>
            <option value="CONCLUSIVE">可形成结论</option>
            <option value="INSUFFICIENT_EVIDENCE">证据不足</option>
            <option value="NO_EVIDENCE">无证据</option>
          </select>
        </label>

        <div className="tt-search min-w-[13rem] flex-1">
          <Search
            aria-hidden="true"
            className="size-3.5 shrink-0 text-slate-400"
          />
          <input
            aria-label="搜索学生姓名或学号"
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="跨页搜索姓名或学号"
            type="search"
            value={keyword}
          />
          {keyword ? (
            <button
              aria-label="清除搜索"
              className="rounded p-0.5 text-slate-400 hover:text-slate-700"
              onClick={() => {
                setKeyword("");
                navigateFilters({ keyword: "" });
              }}
              type="button"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          ) : null}
        </div>

        {hasActiveFilters ? (
          <button
            className="tt-btn-ghost shrink-0"
            onClick={() => {
              setKeyword("");
              setEvidenceState("");
              navigateFilters({ keyword: "", evidenceState: "" });
            }}
            type="button"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            重置
          </button>
        ) : null}

        <span className="text-muted-foreground ml-auto text-sm tabular-nums">
          共 {totalCount} 名学生
          <RefreshFeedback active={pending} className="ms-2" />
        </span>
      </form>

      {filteredItems.length === 0 ? (
        hasActiveFilters ? (
          <EmptyState
            action={
              <button
                className="tt-btn-line"
                onClick={() => {
                  setKeyword("");
                  setEvidenceState("");
                  navigateFilters({ keyword: "", evidenceState: "" });
                }}
                type="button"
              >
                清除筛选条件
              </button>
            }
            description="全部页码中未找到匹配的学生画像，可清空关键词或切换证据状态查看。"
            icon={Users}
            title="没有匹配的学生"
          />
        ) : (
          <EmptyState
            action={
              <Link
                className="tt-btn"
                href={`/teacher/courses/${courseId}/students`}
              >
                管理学生名单
              </Link>
            }
            description="当前课程尚无在读学生，导入名单或待学生加入班级后即可查看学习画像。"
            icon={Users}
            title="暂无在读学生"
          />
        )
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filteredItems.map((item) => (
            <article
              className="bg-card flex flex-col rounded-xl border border-slate-200 p-5 transition-colors hover:border-sky-200"
              key={item.student.id}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-slate-900">
                    {item.student.displayName ?? "未命名学生"}
                  </h2>
                  <p className="text-muted-foreground mt-1 text-xs tabular-nums">
                    {item.student.studentNo ?? "无学号"}
                  </p>
                </div>
                <StatusBadge tone={stateTones[item.evidenceState] ?? "neutral"}>
                  {stateLabels[item.evidenceState] ?? item.evidenceState}
                </StatusBadge>
              </div>
              <p className="mt-3 text-sm leading-6 text-slate-700">
                {item.summary}
              </p>
              <p className="text-muted-foreground mt-3 text-xs tabular-nums">
                稳定知识点 {item.conclusiveConceptCount} 个 · 平均掌握度{" "}
                {item.conclusiveAverageMastery ?? "—"}% · 快照 #
                {item.revisionNumber}
              </p>
              <Link
                className="tt-btn mt-4 w-fit"
                href={keepAnalyticsOrigin(
                  withClassroomQuery(
                    `/teacher/courses/${courseId}/students/${item.student.id}/profile`,
                    selectedClassroomId,
                  ),
                  { from: analyticsFrom, section: analyticsSection },
                )}
              >
                查看证据详情
              </Link>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
