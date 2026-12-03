"use client";

import { CheckCircle2, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useEffect, useRef, useState } from "react";

import { CopyJoinCodeButton } from "@/components/classrooms/copy-join-code-button";
import { requestApi } from "@/components/classrooms/request-api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface TeacherClassroomControlsProps {
  classroomId: string;
  initialJoinCode: string;
  isClosed: boolean;
  isCourseArchived?: boolean;
  embedded?: boolean;
  highlightComplete?: boolean;
}

export function TeacherClassroomControls({
  classroomId,
  initialJoinCode,
  isClosed,
  isCourseArchived = false,
  embedded = false,
  highlightComplete = false,
}: TeacherClassroomControlsProps) {
  const router = useRouter();
  const completeSectionRef = useRef<HTMLElement>(null);
  const completeButtonRef = useRef<HTMLButtonElement>(null);
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [confirmMode, setConfirmMode] = useState<"code" | "complete" | null>(
    null,
  );
  const [pendingAction, setPendingAction] = useState<"code" | "close" | null>(
    null,
  );
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!highlightComplete || isClosed) return;
    const frame = window.requestAnimationFrame(() => {
      completeSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
      completeButtonRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [highlightComplete, isClosed]);

  async function executeRegenerateCode() {
    setPendingAction("code");
    setError(null);
    setSuccessMessage(null);
    const result = await requestApi<{ joinCode: string }>(
      `/api/teacher/classrooms/${classroomId}/join-code`,
      { method: "POST" },
    );
    setPendingAction(null);
    setConfirmMode(null);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setJoinCode(result.data.joinCode);
    setSuccessMessage("已生成新邀请码，旧邀请码已立即失效。");
    router.refresh();
  }

  async function executeCompleteClassroom() {
    setPendingAction("close");
    setError(null);
    setSuccessMessage(null);
    const result = await requestApi<{ id: string }>(
      `/api/teacher/classrooms/${classroomId}/complete`,
      { method: "POST" },
    );
    setPendingAction(null);
    setConfirmMode(null);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setSuccessMessage("已确认结课，作业已转入历史作业。");
    router.refresh();
  }

  return (
    <div
      className={
        embedded
          ? "space-y-3.5"
          : "bg-card space-y-3.5 rounded-xl border border-slate-200 p-4"
      }
    >
      {isClosed ? (
        <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <h3 className="text-sm font-semibold text-slate-900">
            {isCourseArchived
              ? "班级已随原课程归档结课"
              : "班级已停止新教学活动"}
          </h3>
          <p className="text-muted-foreground mt-1.5 text-xs leading-5">
            {isCourseArchived
              ? "原关联课程已归档，本班邀请码已停用并停止新学生加入；历史成员、作答与成绩数据完整保留。"
              : "班级已结课或关闭，邀请码已停用并停止新学生加入；成员和历史数据保留，可继续批改、发布成绩与生成报告。"}
          </p>
        </section>
      ) : (
        <>
          {isCourseArchived ? (
            <section className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
              <h3 className="text-sm font-semibold text-amber-950">
                班级加入码已停用（原课程已归档）
              </h3>
              <p className="mt-1 text-xs leading-5 text-amber-900/90">
                原关联课程已归档，不再支持新学生凭邀请码加入或重新生成邀请码。请点击下方「确认结课」将班级状态同步收口。
              </p>
            </section>
          ) : (
            <section className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-slate-900">
                    班级加入码
                  </h3>
                  <p className="text-muted-foreground mt-1 text-xs leading-5">
                    学生凭此码自助加入本班；重新生成后旧加入码立即失效。
                  </p>
                </div>
                <span className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1 font-mono text-base font-bold tracking-widest text-sky-800">
                  {joinCode}
                </span>
              </div>
              <div className="mt-3.5 flex flex-wrap items-center gap-2">
                <CopyJoinCodeButton
                  joinCode={joinCode}
                  labelPrefix="复制加入码"
                />
                <button
                  className="tt-btn-line"
                  disabled={pendingAction !== null}
                  onClick={() => setConfirmMode("code")}
                  type="button"
                >
                  <RefreshCw aria-hidden="true" className="size-3.5" />
                  {pendingAction === "code" ? "正在生成…" : "重新生成邀请码"}
                </button>
              </div>
            </section>
          )}

          <section
            id="classroom-complete-section"
            ref={completeSectionRef}
            className={`scroll-mt-4 rounded-xl border p-4 transition-shadow ${
              highlightComplete
                ? "border-amber-400 bg-amber-50/85 ring-2 ring-amber-300/70 ring-offset-2"
                : "border-amber-200 bg-amber-50/55"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-amber-950">
                    确认本班结课
                  </h3>
                  {highlightComplete ? (
                    <span className="inline-flex items-center rounded-md border border-amber-300/90 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-900">
                      请在此确认结课
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-xs leading-5 text-amber-900/85">
                  结课后停止学生新提交与入班，相关作业自动转入历史；仍可批改、发布成绩与生成质量报告。
                </p>
              </div>
              <button
                ref={completeButtonRef}
                className="tt-btn shrink-0"
                disabled={pendingAction !== null}
                onClick={() => setConfirmMode("complete")}
                type="button"
              >
                <CheckCircle2 aria-hidden="true" className="size-3.5" />
                {pendingAction === "close" ? "正在结课…" : "确认结课"}
              </button>
            </div>
          </section>
        </>
      )}

      {successMessage ? (
        <p role="status" className="text-xs font-medium text-emerald-700">
          {successMessage}
        </p>
      ) : null}
      {error ? (
        <p
          className="bg-destructive/10 text-destructive rounded-lg p-3 text-xs"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      <ConfirmDialog
        open={confirmMode === "code"}
        title="确认重新生成邀请码"
        confirmLabel="重新生成"
        busy={pendingAction === "code"}
        onCancel={() => setConfirmMode(null)}
        onConfirm={() => void executeRegenerateCode()}
      >
        <p>
          重新生成后旧邀请码将立即失效，尚未入班的学生需使用新邀请码加入。已入班学生不受影响。
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmMode === "complete"}
        title="确认本班结课"
        confirmLabel="确认结课"
        tone="warning"
        busy={pendingAction === "close"}
        onCancel={() => setConfirmMode(null)}
        onConfirm={() => void executeCompleteClassroom()}
      >
        <p>
          确认结课后将停止学生作答、入班及新教学活动，相关作业自动转入历史。已有成员与成绩数据保留，仍可完成批改、发布成绩和生成报告。
        </p>
      </ConfirmDialog>
    </div>
  );
}
