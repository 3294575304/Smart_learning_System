"use client";

import { useEffect, useState, type ComponentProps } from "react";
import { LoaderCircle, AlertCircle } from "lucide-react";
import { requestApi } from "./request-api";
import { CourseObjectiveWorkbench } from "./course-objective-workbench";
import { MultiCourseObjectiveOverview } from "./multi-course-objective-overview";
import type {
  CourseObjectiveAnalytics,
  MultiCourseObjectiveSummaryRow,
} from "@/services/course-analytics/objective-calculations";

type Payload =
  | { kind: "course"; analytics: CourseObjectiveAnalytics }
  | { kind: "overview"; rows: MultiCourseObjectiveSummaryRow[] };

function useObjectives(params: URLSearchParams) {
  const url = "/api/teacher/results/objectives?" + params.toString();
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      controller.abort();
      setError("加载课程目标超时，请重试。");
    }, 30000);
    async function load() {
      const result = await requestApi<Payload>(url, {
        cache: "no-store",
        signal: controller.signal,
      });
      window.clearTimeout(timeout);
      if (controller.signal.aborted) return;
      if (!result.success) {
        setError(result.error || "学情数据加载失败。");
        return;
      }
      const payload = result.data;
      const single = new URL(url, window.location.origin).searchParams.has(
        "courseId",
      );
      if (
        single
          ? payload?.kind !== "course" ||
            !Array.isArray(payload.analytics?.objectives) ||
            !Array.isArray(payload.analytics?.classrooms)
          : payload?.kind !== "overview" || !Array.isArray(payload.rows)
      ) {
        setError("返回的学情数据格式异常，请重试。");
        return;
      }
      setData(payload);
    }
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [url, attempt]);

  const feedback = (
    <div
      className="tt-fbar flex flex-wrap items-center gap-3"
      role={error ? "alert" : "status"}
      aria-busy={!error}
    >
      {error ? (
        <AlertCircle aria-hidden className="size-4 text-red-600" />
      ) : (
        <LoaderCircle
          aria-hidden
          className="size-4 animate-spin text-sky-700"
        />
      )}
      <span className="tt-sub">{error || "正在加载课程目标数据…"}</span>
      {error && (
        <button
          type="button"
          className="tt-btn-line"
          onClick={() => {
            setError("");
            setAttempt((value) => value + 1);
          }}
        >
          重新加载
        </button>
      )}
    </div>
  );
  return { data, feedback, error };
}

export function AnalyticsOverview({ section }: { section: string }) {
  const { data, feedback } = useObjectives(new URLSearchParams({ section }));
  if (data?.kind !== "overview") return feedback;
  if (!data.rows.length)
    return (
      <p role="status" className="tt-fbar tt-sub">
        当前范围暂无可分析的课程。
      </p>
    );
  return <MultiCourseObjectiveOverview rows={data.rows} section={section} />;
}

export function AnalyticsCourse(
  props: Omit<ComponentProps<typeof CourseObjectiveWorkbench>, "analytics">,
) {
  const params = new URLSearchParams({
    courseId: props.courseId,
    section: props.reportingSection,
  });
  if (props.classroomId) params.set("classroomId", props.classroomId);
  const { data, feedback, error } = useObjectives(params);
  if (data?.kind !== "course")
    return (
      <div className="space-y-4">
        {feedback}
        {error && props.secondaryPanel}
      </div>
    );
  if (!data.analytics.classrooms.length)
    return (
      <div className="space-y-4">
        <p role="status" className="tt-fbar tt-sub">
          当前教学范围暂无班级。请在上方切换教学范围。
        </p>
        {props.secondaryPanel}
      </div>
    );
  return <CourseObjectiveWorkbench {...props} analytics={data.analytics} />;
}
