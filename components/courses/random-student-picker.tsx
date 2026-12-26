"use client";

import {
  Check,
  Maximize2,
  Minimize2,
  RotateCcw,
  Shuffle,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ParticipationBonusDialog } from "@/components/courses/participation-bonus-dialog";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import styles from "./random-student-picker.module.css";

interface Candidate {
  id: string;
  name: string;
  studentNo: string;
}

const PICK_COUNTS = [1, 2, 3, 5] as const;

export function RandomStudentPicker({
  students,
  courseId,
  classroomId,
  classrooms = [],
}: {
  students: Candidate[];
  courseId?: string;
  classroomId?: string;
  classrooms?: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const storageKey =
    courseId && classroomId
      ? `zhixue:random-picker:${courseId}:${classroomId}`
      : null;

  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [answeredMap, setAnsweredMap] = useState<
    Record<string, "DONE" | "SKIP">
  >({});
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [lastBatchIds, setLastBatchIds] = useState<string[]>([]);
  const [pickCount, setPickCount] = useState<number>(1);
  const [rollingStudents, setRollingStudents] = useState<Candidate[] | null>(
    null,
  );
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [bonusStudent, setBonusStudent] = useState<Candidate | null>(null);
  const [bonusNotice, setBonusNotice] = useState("");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const drawing = useRef(false);
  const isDrawing = rollingStudents !== null;

  const validStudentIds = useMemo(
    () => new Set(students.map((student) => student.id)),
    [students],
  );

  // Restore round history from sessionStorage to prevent accidental refresh loss.
  useEffect(() => {
    if (!storageKey || typeof window === "undefined") return;
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const filtered = parsed.filter(
          (id): id is string =>
            typeof id === "string" && validStudentIds.has(id),
        );
        if (filtered.length > 0) {
          setPickedIds(filtered);
          setLastBatchIds([filtered[filtered.length - 1]]);
        }
      }
    } catch {
      // Ignore storage access errors.
    }
  }, [storageKey, validStudentIds]);

  useEffect(() => {
    if (!storageKey || typeof window === "undefined") return;
    try {
      if (pickedIds.length === 0) window.sessionStorage.removeItem(storageKey);
      else window.sessionStorage.setItem(storageKey, JSON.stringify(pickedIds));
    } catch {
      // Ignore storage quota errors.
    }
  }, [pickedIds, storageKey]);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () =>
      document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  const pickedSet = useMemo(() => new Set(pickedIds), [pickedIds]);
  const remaining = useMemo(
    () => students.filter((student) => !pickedSet.has(student.id)),
    [pickedSet, students],
  );
  const lastBatchStudents = useMemo(
    () =>
      lastBatchIds
        .map((id) => students.find((student) => student.id === id))
        .filter((item): item is Candidate => Boolean(item)),
    [lastBatchIds, students],
  );

  const draw = useCallback(() => {
    if (drawing.current || students.length === 0) return;
    const startingNewRound = remaining.length === 0;
    const pool = startingNewRound ? [...students] : [...remaining];
    if (pool.length === 0) return;
    drawing.current = true;

    const actualCount = Math.min(pickCount, pool.length);
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const chosen = shuffled.slice(0, actualCount);
    const chosenIds = chosen.map((item) => item.id);

    const finish = () => {
      timer.current = null;
      drawing.current = false;
      setPickedIds((ids) =>
        startingNewRound ? chosenIds : [...ids, ...chosenIds],
      );
      setLastBatchIds(chosenIds);
      setRollingStudents(null);
      if (soundEnabled && typeof window !== "undefined") {
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.setValueAtTime(660, ctx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(
              880,
              ctx.currentTime + 0.14,
            );
            gain.gain.setValueAtTime(0.08, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(
              0.001,
              ctx.currentTime + 0.28,
            );
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.3);
          }
        } catch {
          // Ignore Web Audio restrictions.
        }
      }
    };

    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setRollingStudents(chosen);
      timer.current = setTimeout(finish, 260);
      return;
    }

    let frame = 0;
    const roll = () => {
      if (frame === 22) {
        finish();
        return;
      }
      const preview: Candidate[] = [];
      for (let k = 0; k < actualCount; k++) {
        preview.push(pool[Math.floor(Math.random() * pool.length)]);
      }
      setRollingStudents(preview);
      frame += 1;
      timer.current = setTimeout(roll, 42 + Math.pow(frame / 22, 3) * 190);
    };
    roll();
  }, [pickCount, remaining, soundEnabled, students]);

  // Support Spacebar shortcut for classroom projection.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" || resetConfirmOpen || bonusStudent) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      draw();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [bonusStudent, draw, resetConfirmOpen]);

  function handleClassroomSwitch(nextClassroomId: string) {
    if (!courseId || !nextClassroomId) return;
    const params = new URLSearchParams();
    params.set("classroomId", nextClassroomId);
    for (const key of ["from", "fromCourseId", "fromClassroomId"] as const) {
      const value = searchParams?.get(key);
      if (value) params.set(key, value);
    }
    router.push(
      `/teacher/courses/${courseId}/random-picker?${params.toString()}`,
    );
  }

  async function toggleFullscreen() {
    if (!containerRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await containerRef.current.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial.
    }
  }

  const displayedStudents = rollingStudents ?? lastBatchStudents;

  return (
    <div
      ref={containerRef}
      className={`space-y-4 ${isFullscreen ? "flex min-h-screen flex-col justify-center bg-slate-50 p-8" : ""}`}
    >
      <div
        data-guide-target="picker-controls"
        className="tt-fbar-card px-4 py-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {classrooms.length > 1 && courseId ? (
              <>
                <label className="flex items-center gap-2 text-[13px] text-slate-600">
                  <span className="shrink-0 font-medium text-slate-700">
                    上课班级
                  </span>
                  <select
                    aria-label="切换随机选人班级"
                    className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
                    disabled={isDrawing}
                    onChange={(event) =>
                      handleClassroomSwitch(event.target.value)
                    }
                    value={classroomId ?? ""}
                  >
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
            <div className="flex items-center gap-2 text-sm text-slate-600">
              <SegmentedTabs
                ariaLabel="单次抽取人数"
                items={PICK_COUNTS.map((count) => ({
                  value: String(count),
                  label: `${count} 人`,
                  disabled: isDrawing,
                }))}
                onChange={(nextValue) => {
                  const next = Number(nextValue) as (typeof PICK_COUNTS)[number];
                  if (PICK_COUNTS.includes(next)) setPickCount(next);
                }}
                value={String(pickCount)}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 tabular-nums">
              共 {students.length} 人 · 本轮剩余 {remaining.length} 人
            </span>
            <button
              aria-pressed={soundEnabled}
              className="tt-btn-line"
              onClick={() => setSoundEnabled((prev) => !prev)}
              title={soundEnabled ? "关闭揭晓提示音" : "开启揭晓提示音"}
              type="button"
            >
              {soundEnabled ? (
                <>
                  <Volume2 aria-hidden="true" className="size-4 text-sky-700" />
                  提示音开
                </>
              ) : (
                <>
                  <VolumeX
                    aria-hidden="true"
                    className="size-4 text-slate-400"
                  />
                  静音
                </>
              )}
            </button>
            <button
              className="tt-btn-line"
              onClick={() => void toggleFullscreen()}
              type="button"
            >
              {isFullscreen ? (
                <>
                  <Minimize2 aria-hidden="true" className="size-4" />
                  退出全屏
                </>
              ) : (
                <>
                  <Maximize2 aria-hidden="true" className="size-4" />
                  全屏投屏
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(19rem,1fr)] xl:items-stretch">
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
          <div
            aria-live={isDrawing ? "off" : "polite"}
            aria-busy={isDrawing}
            className={`${styles.stage} flex min-h-60 flex-1 flex-col items-center justify-center rounded-xl border p-8 text-center transition-colors`}
          >
            {displayedStudents.length > 0 ? (
              <>
                <p className="text-xs font-semibold tracking-wide text-sky-700">
                  {isDrawing
                    ? "正在随机抽取…"
                    : displayedStudents.length > 1
                      ? `本次抽中 ${displayedStudents.length} 名同学`
                      : "本次抽中"}
                </p>
                {displayedStudents.length === 1 ? (
                  <>
                    <p
                      className={`${styles.name} mt-3 text-4xl font-bold tracking-tight sm:text-5xl ${isDrawing ? "motion-safe:animate-pulse" : ""}`}
                    >
                      {displayedStudents[0].name}
                    </p>
                    {displayedStudents[0].studentNo ? (
                      <p className="mt-2.5 text-base text-slate-600 tabular-nums">
                        学号 {displayedStudents[0].studentNo}
                      </p>
                    ) : null}
                  </>
                ) : (
                  <div className="mt-4 flex flex-wrap justify-center gap-3">
                    {displayedStudents.map((student, idx) => (
                      <div
                        className={`min-w-[9.5rem] rounded-xl border border-sky-200 bg-white px-4 py-3 shadow-xs transition-all ${
                          !isDrawing ? "sl-pop-check" : ""
                        }`}
                        key={`${student.id}-${idx}-${isDrawing ? "roll" : "done"}`}
                      >
                        <p
                          className={`${styles.name} text-2xl font-bold ${isDrawing ? "motion-safe:animate-pulse" : ""}`}
                        >
                          {student.name}
                        </p>
                        {student.studentNo ? (
                          <p className="mt-1 text-xs text-slate-500 tabular-nums">
                            {student.studentNo}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-2">
                <p className="text-lg font-semibold text-slate-800">
                  准备就绪，随时开始课堂点名
                </p>
                <p className="text-sm text-slate-500">
                  点击下方按钮或直接按键盘{" "}
                  <kbd className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs text-slate-700">
                    Space
                  </kbd>{" "}
                  空格键即可抽取
                </p>
              </div>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <button
                data-guide-target="picker-draw"
                type="button"
                onClick={draw}
                disabled={students.length === 0 || isDrawing}
                className="tt-btn min-h-11 px-6 text-base disabled:cursor-wait disabled:opacity-60"
              >
                <Shuffle aria-hidden="true" className="size-4" />
                {isDrawing
                  ? "抽取中…"
                  : remaining.length === 0
                    ? "开始新一轮"
                    : `随机抽取 ${pickCount} 人（空格）`}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (pickedIds.length > 0) setResetConfirmOpen(true);
                }}
                disabled={isDrawing || pickedIds.length === 0}
                className="tt-btn-line min-h-11 disabled:opacity-50"
              >
                <RotateCcw aria-hidden="true" className="size-4" />
                重置本轮
              </button>
            </div>
            <p className="text-xs text-slate-500">
              同一轮内不重复抽取 · 刷新页面自动保留本轮记录
            </p>
          </div>
        </div>

        <section
          data-guide-target="picker-history"
          aria-labelledby="picker-history-title"
          className="flex flex-col rounded-xl border border-slate-200 bg-white p-5"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <h2
              id="picker-history-title"
              className="font-semibold text-slate-900"
            >
              本轮点名记录
            </h2>
            <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700 tabular-nums">
              已选 {pickedIds.length} / {students.length} 人
            </span>
          </div>
          {bonusNotice && (
            <p className="mt-2 text-sm text-emerald-700" role="status">
              {bonusNotice}
            </p>
          )}
          {pickedIds.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-10 text-sm text-slate-500">
              本轮尚未点名，抽取结果会按倒序显示在这里。
            </div>
          ) : (
            <ol className="mt-3 max-h-[26rem] space-y-2 overflow-y-auto pr-1">
              {[...pickedIds].reverse().map((id, revIndex) => {
                const order = pickedIds.length - revIndex;
                const student = students.find((item) => item.id === id);
                if (!student) return null;
                const isLatest = lastBatchIds.includes(id);
                return (
                  <li
                    key={id}
                    className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm ${
                      isLatest
                        ? "border-sky-300 bg-sky-50/80"
                        : "border-slate-200/80 bg-slate-50/60"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="w-7 shrink-0 text-xs font-semibold text-slate-500 tabular-nums">
                        #{order}
                      </span>
                      <span className="truncate font-medium text-slate-900">
                        {student.name}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {student.studentNo ? (
                        <span className="text-xs text-slate-500 tabular-nums">
                          {student.studentNo}
                        </span>
                      ) : null}
                      {courseId && classroomId && (
                        <button
                          type="button"
                          className="rounded-md border border-sky-200 bg-white px-2 py-0.5 text-[11px] font-medium text-sky-700 hover:bg-sky-50"
                          onClick={() => setBonusStudent(student)}
                        >
                          加分
                        </button>
                      )}
                      <button
                        aria-pressed={answeredMap[id] === "DONE"}
                        className={`inline-flex items-center gap-0.5 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          answeredMap[id] === "DONE"
                            ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                            : "border-slate-200 bg-white text-slate-600 hover:border-emerald-200 hover:text-emerald-700"
                        }`}
                        onClick={() =>
                          setAnsweredMap((prev) => ({
                            ...prev,
                            [id]: prev[id] === "DONE" ? "SKIP" : "DONE",
                          }))
                        }
                        type="button"
                      >
                        {answeredMap[id] === "DONE" ? (
                          <>
                            <Check aria-hidden="true" className="size-3" />
                            已答
                          </>
                        ) : answeredMap[id] === "SKIP" ? (
                          "跳过"
                        ) : (
                          "标记"
                        )}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>

      {bonusStudent && courseId && classroomId && (
        <ParticipationBonusDialog
          student={bonusStudent}
          courseId={courseId}
          classroomId={classroomId}
          onClose={() => setBonusStudent(null)}
          onSaved={(points) => {
            setBonusNotice(`已记录 ${bonusStudent.name} 的课堂加分 +${points}`);
            setBonusStudent(null);
          }}
        />
      )}
      <ConfirmDialog
        busy={false}
        cancelLabel="保留记录"
        confirmLabel="确认重置"
        onCancel={() => setResetConfirmOpen(false)}
        onConfirm={() => {
          setPickedIds([]);
          setAnsweredMap({});
          setLastBatchIds([]);
          setResetConfirmOpen(false);
        }}
        open={resetConfirmOpen}
        title="重置本轮点名记录"
        tone="warning"
      >
        <p>
          当前已有{" "}
          <strong className="text-slate-900">{pickedIds.length}</strong>{" "}
          名同学被抽中，重置后将清空本轮记录并重新纳入全班候选名单。
        </p>
      </ConfirmDialog>
    </div>
  );
}
