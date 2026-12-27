"use client";

import { ArrowRight, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useRef } from "react";

import { TaskProgressStrip } from "@/components/ui/task-progress-strip";
import {
  runGenerateRecommendations,
  type RecommendationGenerationFeedback,
} from "@/components/recommendations/recommendation-actions";
import { generateRecommendations } from "@/lib/api/recommendations";

export interface RecommendationClassroomOption {
  id: string;
  name: string;
}

interface Props {
  classrooms: RecommendationClassroomOption[];
  studentId: string;
  initialClassroomId?: string;
  onPendingChange?: (pending: boolean) => void;
}

export function isGenerateRecommendationDisabled(
  pending: boolean,
  classroomCount: number,
): boolean {
  return pending || classroomCount === 0;
}

export function GenerateRecommendationsForm({
  classrooms,
  studentId,
  initialClassroomId,
  onPendingChange,
}: Props) {
  const router = useRouter();
  const [classroomId, setClassroomId] = useState(
    classrooms.find((item) => item.id === initialClassroomId)?.id ??
      classrooms[0]?.id ??
      "",
  );
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] =
    useState<RecommendationGenerationFeedback | null>(null);

  const generationRequest = useRef<{ classroomId: string; id: string } | null>(
    null,
  );
  const generationBusy = useRef(false);
  async function generate() {
    if (pending || generationBusy.current || !classroomId) return;
    if (generationRequest.current?.classroomId !== classroomId)
      generationRequest.current = { classroomId, id: crypto.randomUUID() };
    generationBusy.current = true;
    setPending(true);
    setFeedback(null);
    onPendingChange?.(true);
    try {
      const result = await runGenerateRecommendations(
        {
          requestId: generationRequest.current.id,
          studentId,
          classroomId,
          limit: 10,
        },
        { generate: generateRecommendations, refresh: () => router.refresh() },
      );
      setFeedback(result);
      if (result.kind === "success") generationRequest.current = null;
    } finally {
      generationBusy.current = false;
      setPending(false);
      onPendingChange?.(false);
    }
  }

  return (
    <div className="min-w-0">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end">
        {classrooms.length > 1 ? (
          <div className="min-w-0 sm:min-w-48">
            <label
              className="mb-1 block text-sm font-medium"
              htmlFor="classroom"
            >
              推荐范围
            </label>
            <select
              className="h-10 w-full max-w-full rounded-md border bg-white px-3 text-sm"
              disabled={pending}
              id="classroom"
              onChange={(event) => {
                setClassroomId(event.target.value);
                setFeedback(null);
              }}
              value={classroomId}
            >
              {classrooms.map((classroom) => (
                <option key={classroom.id} value={classroom.id}>
                  {classroom.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {feedback?.kind === "success" ? (
          <Link
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50 py-3 pr-7 pl-4 text-sm font-semibold text-teal-800 transition hover:border-teal-400"
            href={feedback.practiceHref}
          >
            <span role="status">{feedback.message}</span>
            <span className="inline-flex shrink-0 items-center gap-1 text-xs">
              开始练习 <ArrowRight aria-hidden="true" className="size-4" />
            </span>
          </Link>
        ) : (
          <button
            aria-busy={pending}
            className="group flex w-full items-center gap-3 rounded-xl border border-sky-200 bg-sky-50/70 py-3 pr-7 pl-4 text-left text-sky-800 transition hover:border-sky-400 hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isGenerateRecommendationDisabled(
              pending,
              classrooms.length,
            )}
            onClick={() => void generate()}
            type="button"
          >
            <Sparkles
              aria-hidden="true"
              className="size-5 shrink-0 text-sky-600"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold">
                {pending ? "正在生成推荐…" : "根据近期答题生成推荐"}
              </span>
              <span className="mt-0.5 block text-xs text-slate-600">
                按当前教学班推荐，最多 10 题，不使用自选章节。
              </span>
            </span>
            <ArrowRight
              aria-hidden="true"
              className="size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
            />
          </button>
        )}
      </div>
      {pending ? (
        <TaskProgressStrip
          className="mt-3 max-w-xl"
          hint="正在根据近期错题和知识点掌握情况匹配练习。"
          label="正在生成个性化练习推荐…"
          tone="ai"
        />
      ) : null}
      {classrooms.length === 0 ? (
        <p className="mt-2 text-sm text-amber-700" role="status">
          加入开放中的班级后才能生成推荐练习。
        </p>
      ) : null}
      {feedback?.kind === "error" ? (
        <p className="mt-2 text-xs text-red-700" role="alert">
          {feedback.message}
        </p>
      ) : null}
    </div>
  );
}
