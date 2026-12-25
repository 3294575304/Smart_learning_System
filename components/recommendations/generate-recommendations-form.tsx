"use client";

import { TaskProgressStrip } from "@/components/ui/task-progress-strip";

import { useRouter } from "next/navigation";
import { useState, useRef } from "react";

import { runGenerateRecommendations } from "@/components/recommendations/recommendation-actions";
import { generateRecommendations } from "@/lib/api/recommendations";

export interface RecommendationClassroomOption {
  id: string;
  name: string;
}

interface Props {
  classrooms: RecommendationClassroomOption[];
  studentId: string;
  initialClassroomId?: string;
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
}: Props) {
  const router = useRouter();
  const [classroomId, setClassroomId] = useState(
    classrooms.find((item) => item.id === initialClassroomId)?.id ??
      classrooms[0]?.id ??
      "",
  );
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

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
    generationBusy.current = false;
    setPending(false);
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
              onChange={(event) => setClassroomId(event.target.value)}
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
        <button
          aria-busy={pending}
          className="h-10 rounded-md bg-sky-700 px-4 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
          disabled={isGenerateRecommendationDisabled(
            pending,
            classrooms.length,
          )}
          onClick={() => void generate()}
          type="button"
        >
          {pending ? "正在生成…" : "生成新推荐"}
        </button>
      </div>
      {pending ? (
        <TaskProgressStrip
          className="mt-3 max-w-xl"
          hint="系统正在分析近期错题与知识点掌握度，为您匹配最合适的巩固练习。"
          label="正在生成个性化练习推荐…"
          tone="ai"
        />
      ) : null}
      {classrooms.length === 0 ? (
        <p className="mt-2 text-sm text-amber-700" role="status">
          加入开放中的班级后才能生成推荐练习。
        </p>
      ) : null}
      {feedback ? (
        <p
          aria-live="polite"
          className={`mt-2 max-w-xl text-sm ${feedback.kind === "error" ? "text-red-600" : "text-green-700"}`}
          role={feedback.kind === "error" ? "alert" : "status"}
        >
          {feedback.message}
        </p>
      ) : null}
    </div>
  );
}
