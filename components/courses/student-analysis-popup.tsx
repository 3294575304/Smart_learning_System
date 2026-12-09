"use client";

import {
  AlertTriangle,
  ArrowRight,
  BookOpenCheck,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { EditorDialog } from "@/components/assignments/editor-dialog";
import type { TeacherCourseAnalytics } from "@/services/course-analytics/service";

interface StudentAnalysisPopupProps {
  courseId: string;
  courseName: string;
  profilesHref: string;
  overview: TeacherCourseAnalytics["overview"];
  profiles: TeacherCourseAnalytics["profiles"];
  attentionConcepts: TeacherCourseAnalytics["attentionConcepts"];
}

function todayMuteKey(courseId: string) {
  const today = new Date().toISOString().slice(0, 10);
  return `zhixue.student-analysis.muted.${courseId}.${today}`;
}

export function StudentAnalysisPopup({
  courseId,
  courseName,
  profilesHref,
  overview,
  profiles,
  attentionConcepts,
}: StudentAnalysisPopupProps) {
  const searchParams = useSearchParams();
  const autoOpenModal = searchParams.get("openAnalysis") === "1";

  const [toastOpen, setToastOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(autoOpenModal);
  const [muteToday, setMuteToday] = useState(false);

  const hasAlerts =
    profiles.attentionStudentCount > 0 ||
    attentionConcepts.length > 0 ||
    overview.pendingReviewCount > 0;

  useEffect(() => {
    if (autoOpenModal) {
      setModalOpen(true);
      setToastOpen(false);
      return;
    }
    try {
      const muted = window.localStorage.getItem(todayMuteKey(courseId)) === "1";
      setMuteToday(muted);
      if (!muted) {
        setToastOpen(true);
      }
    } catch {
      setToastOpen(true);
    }
  }, [courseId, autoOpenModal]);

  function handleMuteChange(checked: boolean) {
    setMuteToday(checked);
    try {
      if (checked) {
        window.localStorage.setItem(todayMuteKey(courseId), "1");
      } else {
        window.localStorage.removeItem(todayMuteKey(courseId));
      }
    } catch {
      // Ignore storage errors.
    }
  }

  const topWeakConcepts = attentionConcepts.slice(0, 5);
  const suggestions: string[] = [];
  if (profiles.attentionStudentCount > 0) {
    suggestions.push(
      `当前有 ${profiles.attentionStudentCount} 名学生章节掌握度偏低，建议前往「课程画像」定位名单并进行针对性课后辅导。`,
    );
  }
  if (topWeakConcepts.length > 0) {
    const names = topWeakConcepts
      .slice(0, 3)
      .map((item) => `「${item.name}」`)
      .join("、");
    suggestions.push(
      `班级共性薄弱知识点集中在 ${names}，建议在下次课前用 5 分钟集中串讲，或通过 AI 出题布置 2–3 道巩固小测。`,
    );
  }
  if (profiles.evidencePendingCount > 0) {
    suggestions.push(
      `另有 ${profiles.evidencePendingCount} 名学生学习数据尚不充分，可提醒其按时完成近期作业与练习以完善学情画像。`,
    );
  }
  if (suggestions.length === 0) {
    suggestions.push(
      `当前「${courseName}」整体学习状态平稳，可继续保持教学节奏或布置拓展练习进一步提升。`,
    );
  }

  return (
    <>
      {/* 顶部常驻呼出按钮（方便老师随时手动打开） */}
      <button
        type="button"
        onClick={() => {
          setToastOpen(false);
          setModalOpen(true);
        }}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-200/90 bg-amber-50/85 px-3 py-1.5 text-xs font-medium text-amber-900 transition-colors hover:border-amber-300 hover:bg-amber-100/80"
      >
        <Sparkles aria-hidden="true" className="size-3.5 text-amber-700" />
        <span>学生学情分析</span>
        {profiles.attentionStudentCount > 0 ? (
          <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] leading-none font-semibold text-white tabular-nums">
            {profiles.attentionStudentCount}
          </span>
        ) : null}
      </button>

      {/* 方案 B：右下角自动弹出轻浮窗（不遮挡主内容，避开右侧 AI 助手） */}
      {toastOpen && !modalOpen ? (
        <aside
          aria-label="AI 学生学情洞察提示"
          aria-live="polite"
          className="fixed right-20 bottom-6 z-40 w-[min(390px,calc(100vw-2.5rem))] overflow-hidden rounded-xl border border-sky-200 bg-white shadow-xl"
        >
          <div className="flex items-start gap-3 p-4">
            <span
              aria-hidden="true"
              className={`grid size-9 shrink-0 place-items-center rounded-full ${
                hasAlerts
                  ? "bg-amber-50 text-amber-700"
                  : "bg-sky-50 text-sky-700"
              }`}
            >
              {hasAlerts ? (
                <AlertTriangle className="size-4" />
              ) : (
                <Sparkles className="size-4" />
              )}
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                    AI 学生分析
                  </span>
                  <h3 className="text-sm font-semibold text-slate-900">
                    {profiles.attentionStudentCount > 0
                      ? `发现 ${profiles.attentionStudentCount} 位同学需关注`
                      : `「${courseName}」学情诊断已就绪`}
                  </h3>
                </div>
                <button
                  aria-label="关闭学生分析提示"
                  className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                  onClick={() => setToastOpen(false)}
                  type="button"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              </div>
              <p className="text-xs leading-5 text-slate-600">
                {topWeakConcepts.length > 0
                  ? `共性薄弱点集中在「${topWeakConcepts[0].name}」等 ${topWeakConcepts.length} 个知识点，已生成教学建议。`
                  : `课程平均掌握度 ${profiles.averageMastery !== null ? `${profiles.averageMastery}%` : "待积累"}，点击查看完整学生分析与建议。`}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-4 py-2.5 text-xs">
            <button
              type="button"
              onClick={() => {
                handleMuteChange(true);
                setToastOpen(false);
              }}
              className="text-slate-500 hover:text-slate-800"
            >
              今日不再提示
            </button>
            <button
              type="button"
              onClick={() => {
                setToastOpen(false);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-md bg-sky-700 px-3 py-1.5 font-medium text-white hover:bg-sky-800"
            >
              查看学生分析弹窗
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        </aside>
      ) : null}

      {/* 完整学生分析诊断弹窗 */}
      <EditorDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        panelClassName="max-w-2xl"
        showCloseButton
        title={`学生学情分析与干预建议 · ${courseName}`}
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-500">
            综合本课程学生作业提交、掌握度评估与知识图谱数据自动汇总，帮您快速定位重点关注群体与薄弱知识点。
          </p>

          {/* 3 核心概览指标 */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="rounded-lg border border-amber-200/80 bg-amber-50/60 p-3">
              <div className="flex items-center gap-1.5 text-amber-900">
                <AlertTriangle aria-hidden="true" className="size-3.5" />
                <span>掌握度待提升学生</span>
              </div>
              <p className="mt-1 text-xl font-bold text-amber-950 tabular-nums">
                {profiles.attentionStudentCount} 人
              </p>
              <p className="mt-0.5 text-[11px] text-amber-800/85">
                已评估 {profiles.conclusiveCount} 人 · 数据待补充{" "}
                {profiles.evidencePendingCount} 人
              </p>
            </div>
            <div className="rounded-lg border border-sky-200/80 bg-sky-50/60 p-3">
              <div className="flex items-center gap-1.5 text-sky-900">
                <BookOpenCheck aria-hidden="true" className="size-3.5" />
                <span>课程平均掌握度</span>
              </div>
              <p className="mt-1 text-xl font-bold text-sky-950 tabular-nums">
                {profiles.averageMastery !== null
                  ? `${profiles.averageMastery}%`
                  : "证据不足"}
              </p>
              <p className="mt-0.5 text-[11px] text-sky-800/85">
                已发布作业 {overview.publishedAssignmentCount} 份 · 待批改{" "}
                {overview.pendingReviewCount} 份
              </p>
            </div>
            <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/60 p-3">
              <div className="flex items-center gap-1.5 text-emerald-900">
                <Users aria-hidden="true" className="size-3.5" />
                <span>近期活跃学生</span>
              </div>
              <p className="mt-1 text-xl font-bold text-emerald-950 tabular-nums">
                {overview.recentActiveStudentCount} / {overview.studentCount} 人
              </p>
              <p className="mt-0.5 text-[11px] text-emerald-800/85">
                {overview.recentActiveStudentRate !== null
                  ? `活跃率 ${overview.recentActiveStudentRate}%`
                  : "暂无近期活跃统计"}
              </p>
            </div>
          </div>

          {/* 共性薄弱知识点 */}
          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
            <div className="font-semibold text-slate-900">
              🎯 班级共性薄弱知识点（Top {topWeakConcepts.length}）
            </div>
            {topWeakConcepts.length === 0 ? (
              <p className="text-slate-500">
                当前暂未检测到明显的共性薄弱知识点，随着作业与测验数据积累系统将自动识别。
              </p>
            ) : (
              <ul className="space-y-1.5">
                {topWeakConcepts.map((concept) => (
                  <li
                    key={concept.conceptId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200/80 bg-white px-3 py-2"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-slate-900">
                        {concept.name}
                      </span>
                      {concept.code ? (
                        <span className="ml-2 text-[11px] text-slate-500">
                          {concept.code}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 tabular-nums">
                        掌握度{" "}
                        {concept.averageMastery !== null
                          ? `${concept.averageMastery}%`
                          : "待评估"}
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        待提升 {concept.attentionStudentCount} 人
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* 给老师的教学建议 */}
          <div className="space-y-1.5 rounded-lg border border-sky-200 bg-sky-50/70 p-3.5 text-sky-950">
            <div className="font-semibold">💡 给老师的教学干预建议</div>
            <ul className="list-disc space-y-1 pl-4 leading-5 text-slate-700">
              {suggestions.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          </div>

          {/* 底部控制栏 */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-500">
              <input
                type="checkbox"
                className="accent-sky-700"
                checked={muteToday}
                onChange={(event) => handleMuteChange(event.target.checked)}
              />
              今日进入学情页不再自动弹出浮窗
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/teacher/quality-reports/standalone"
                onClick={() => setModalOpen(false)}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
              >
                一键生成质量报告
              </Link>
              <Link
                href={profilesHref}
                onClick={() => setModalOpen(false)}
                className="inline-flex items-center gap-1 rounded-md bg-sky-700 px-3.5 py-1.5 font-medium text-white hover:bg-sky-800"
              >
                查看课程画像明细
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </EditorDialog>
    </>
  );
}
