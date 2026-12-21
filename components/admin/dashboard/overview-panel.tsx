import {
  BookOpenCheck,
  BrainCircuit,
  ChevronDown,
  ClipboardCheck,
  GraduationCap,
  School,
  Sparkles,
  UserCog,
  Users,
} from "lucide-react";

import {
  SectionError,
  SectionLoading,
} from "@/components/admin/dashboard/section-state";
import { StatCard } from "@/components/dashboard/stat-card";
import { AnimatedNumber } from "@/components/ui/animated-number";
import type { DashboardOverview } from "@/services/admin/dashboard/types";

const capabilityLabels: Record<string, string> = {
  assignment_suggestion: "作业智能组卷",
  quality_report: "教学质量报告",
  question_generation: "批量出题",
  paper_parse: "试卷解析",
  syllabus_parse: "大纲解析",
  graph_enhance: "知识图谱增强",
  question_mapping: "题目知识点映射",
  objective_classify: "课程目标分类",
  student_analysis: "学情分析",
  learning_assistant: "课程答疑",
  teacher_evaluation_intent: "教师评价助手",
  recommend_explain: "课程推荐理由",
  self_reflection: "自我反思",
};

function number(value: number): string {
  return new Intl.NumberFormat("zh-CN").format(value);
}

function rate(count: number, total: number): string {
  return total
    ? new Intl.NumberFormat("zh-CN", {
        style: "percent",
        maximumFractionDigits: 1,
      }).format(count / total)
    : "暂无样本";
}

function comparisonHint(overview: DashboardOverview): string {
  const comparison = overview.users.newUserComparison;
  if (comparison.kind === "NEW")
    return `最近 7 天新增 ${comparison.current}，前 7 天为 0`;
  if (comparison.kind === "NO_CHANGE") return "最近 7 天与前 7 天均无新增";
  const direction = comparison.difference >= 0 ? "增长" : "下降";
  return `最近 7 天新增 ${comparison.current}，较前 7 天${direction} ${Math.abs(comparison.percentage ?? 0)}%`;
}

export function OverviewPanel({
  data,
  error,
  loading,
}: {
  data: DashboardOverview | null;
  error: string | null;
  loading: boolean;
}) {
  if (loading && !data) return <SectionLoading label="正在汇总平台核心指标" />;
  if (error && !data) return <SectionError message={error} />;
  if (!data) return null;
  const question = data.ai.questionGeneration;
  const questionMetrics = [
    {
      label: "候选题采纳率",
      value: rate(question.confirmed, question.generated),
      hint: `${number(question.confirmed)} / ${number(question.generated)} 道已生成`,
    },
    {
      label: "首次结构通过率",
      value: rate(
        question.firstValidationPasses,
        question.firstValidationChecks,
      ),
      hint: `${number(question.firstValidationPasses)} / ${number(question.firstValidationChecks)} 次首次生成`,
    },
    {
      label: "每道候选平均返修",
      value: question.generated
        ? `${(question.reviewEdits / question.generated).toFixed(1)} 次`
        : "暂无样本",
      hint: `${number(question.reviewEdits)} 次教师保存修改`,
    },
    {
      label: "批次未完整生成率",
      value: rate(question.incompleteBatches, question.terminalBatches),
      hint: `${number(question.incompleteBatches)} / ${number(question.terminalBatches)} 个终态批次`,
    },
    {
      label: "修改后采纳占比",
      value: rate(question.editedBeforeConfirmation, question.confirmed),
      hint: `${number(question.editedBeforeConfirmation)} / ${number(question.confirmed)} 道已采纳`,
    },
  ];
  return (
    <section aria-labelledby="overview-title">
      <div className="mb-4">
        <h2 className="font-semibold" id="overview-title">
          核心指标
        </h2>
        <p className="text-muted-foreground mt-1 text-xs">
          截至{" "}
          {new Date(data.generatedAt).toLocaleString("zh-CN", {
            timeZone: data.timeZone,
          })}{" "}
          的数据库汇总。
        </p>
      </div>
      {error ? (
        <p className="mb-3 text-xs text-amber-700">
          刷新失败，当前显示上一次成功数据。
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            icon: Users,
            label: "用户总数",
            value: data.users.total,
            hint: comparisonHint(data),
            href: "/admin/users",
          },
          {
            icon: UserCog,
            label: "教师",
            value: data.users.byRole.TEACHER,
            hint: `启用用户 ${number(data.users.byStatus.ACTIVE)} 人`,
            href: "/admin/users?role=TEACHER",
          },
          {
            icon: GraduationCap,
            label: "学生",
            value: data.users.byRole.STUDENT,
            hint: `禁用用户 ${number(data.users.byStatus.INACTIVE)} 人`,
            href: "/admin/users?role=STUDENT",
          },
          {
            icon: School,
            label: "有效班级",
            value: data.teaching.activeClassroomCount,
            hint: `全部班级 ${number(data.teaching.classroomTotal)} 个`,
            href: "/admin/classrooms",
          },
          {
            icon: BookOpenCheck,
            label: "题目",
            value: data.teaching.questionTotal,
            hint: "排除已软删除题目",
            href: "/admin/questions",
          },
          {
            icon: ClipboardCheck,
            label: "已发布作业",
            value: data.teaching.publishedAssignmentCount,
            hint: `草稿 ${number(data.teaching.draftAssignmentCount)} · 已结束 ${number(data.teaching.closedAssignmentCount)}`,
          },
          {
            icon: ClipboardCheck,
            label: "有效提交",
            value: data.teaching.effectiveSubmissionCount,
            hint: `已批改 ${number(data.teaching.gradedSubmissionCount)} · 待复核 ${number(data.teaching.pendingReviewSubmissionCount)}`,
          },
          {
            icon: BrainCircuit,
            label: "学情分析",
            value: data.learning.generatedAnalysisCount,
            hint: `推荐记录 ${number(data.learning.generatedRecommendationCount)} 条`,
          },
        ].map((card, index) => (
          <div
            key={card.label}
            data-chart-motion="true"
            style={{
              animation: `slFadeSlide 360ms cubic-bezier(0.22, 1, 0.36, 1) ${index * 45}ms both`,
            }}
          >
            <StatCard
              hint={card.hint}
              href={card.href}
              icon={card.icon}
              label={card.label}
              value={<AnimatedNumber value={card.value} />}
            />
          </div>
        ))}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <p
          className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 text-sm shadow-xs"
          data-chart-motion="true"
          style={{
            animation:
              "slFadeSlide 360ms cubic-bezier(0.22, 1, 0.36, 1) 240ms both",
          }}
        >
          <span className="text-muted-foreground block text-xs">
            已批改提交平均得分率
          </span>
          <strong className="mt-1 block text-base font-semibold text-sky-700 tabular-nums">
            {data.learning.averageGradedPercentage === null ? (
              "暂无数据"
            ) : (
              <AnimatedNumber
                decimals={
                  Number.isInteger(data.learning.averageGradedPercentage)
                    ? 0
                    : 1
                }
                suffix="%"
                value={data.learning.averageGradedPercentage}
              />
            )}
          </strong>
        </p>
        <p
          className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 text-sm shadow-xs"
          data-chart-motion="true"
          style={{
            animation:
              "slFadeSlide 360ms cubic-bezier(0.22, 1, 0.36, 1) 285ms both",
          }}
        >
          <span className="text-muted-foreground block text-xs">
            最近 7 天答题
          </span>
          <strong className="mt-1 block text-base font-semibold text-slate-900 tabular-nums">
            <AnimatedNumber
              suffix=" 次"
              value={data.learning.answersLast7Days}
            />
          </strong>
        </p>
        <p
          className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 text-sm shadow-xs"
          data-chart-motion="true"
          style={{
            animation:
              "slFadeSlide 360ms cubic-bezier(0.22, 1, 0.36, 1) 330ms both",
          }}
        >
          <span className="text-muted-foreground block text-xs">
            错误作答记录
          </span>
          <strong className="mt-1 block text-base font-semibold text-slate-900 tabular-nums">
            <AnimatedNumber
              suffix=" 条"
              value={data.learning.incorrectAnswerCount}
            />
          </strong>
        </p>
        <p
          className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 text-sm shadow-xs"
          data-chart-motion="true"
          style={{
            animation:
              "slFadeSlide 360ms cubic-bezier(0.22, 1, 0.36, 1) 375ms both",
          }}
        >
          <span className="text-muted-foreground block text-xs">
            AI 终态成功率
          </span>
          <strong className="mt-1 block text-base font-semibold text-teal-700 tabular-nums">
            {data.ai.successRate === null ? (
              "暂无可比记录"
            ) : (
              <AnimatedNumber
                decimals={Number.isInteger(data.ai.successRate) ? 0 : 1}
                suffix="%"
                value={data.ai.successRate}
              />
            )}
          </strong>
        </p>
      </div>
      <details
        className="group mt-4 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xs"
        data-chart-motion="true"
        style={{
          animation:
            "slFadeSlide 360ms cubic-bezier(0.22, 1, 0.36, 1) 420ms both",
        }}
      >
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-slate-50/90 to-white px-4 py-3.5 transition-colors hover:bg-sky-50/40 [&::-webkit-details-marker]:hidden">
          <div className="flex items-center gap-2">
            <span className="inline-flex size-6 items-center justify-center rounded-md bg-sky-50 text-sky-700">
              <Sparkles aria-hidden="true" className="size-3.5" />
            </span>
            <span className="text-sm font-semibold text-slate-900">
              AI 出题与外部调用监控
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
              近 7 天
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span>
              采纳率{" "}
              <strong className="font-semibold text-slate-900 tabular-nums">
                {rate(question.confirmed, question.generated)}
              </strong>
            </span>
            <span>
              外部调用{" "}
              <strong className="font-semibold text-slate-900 tabular-nums">
                {number(
                  data.ai.gateway.reduce((sum, row) => sum + row.requests, 0),
                )}{" "}
                次
              </strong>
            </span>
            <span className="inline-flex items-center gap-1 font-medium text-sky-700">
              <span className="group-open:hidden">展开详情</span>
              <span className="hidden group-open:inline">收起详情</span>
              <ChevronDown
                aria-hidden="true"
                className="size-3.5 transition-transform duration-200 group-open:rotate-180"
              />
            </span>
          </div>
        </summary>
        <div className="space-y-5 border-t border-slate-100 p-4">
          <div>
            <h3 className="mb-1 text-sm font-semibold text-slate-900">
              近 7 天 AI 出题
            </h3>
            <p className="text-muted-foreground mb-3 text-xs">
              按本校批次创建日期归组，显示截至当前的审核结果。首次结构通过率按已记录的首次生成统计。
            </p>
            <dl className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-5">
              {questionMetrics.map(({ label, value, hint }) => (
                <div
                  className="rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-3"
                  key={label}
                >
                  <dt className="text-muted-foreground text-xs">{label}</dt>
                  <dd className="mt-1 text-base font-semibold text-slate-900 tabular-nums">
                    {value}
                  </dd>
                  <dd className="text-muted-foreground mt-1 text-xs">{hint}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="overflow-x-auto">
            <h3 className="mb-2 text-sm font-semibold text-slate-900">
              近 7 天外部 AI 调用
            </h3>
            {data.ai.gateway.length ? (
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                    {[
                      "能力",
                      "请求",
                      "上游尝试",
                      "失败",
                      "超额",
                      "本地拒绝",
                      "已知 Token",
                      "用量覆盖",
                      "P95 延迟",
                    ].map((heading) => (
                      <th
                        key={heading}
                        scope="col"
                        className="px-2.5 py-2 font-medium"
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {data.ai.gateway.map((row) => (
                    <tr
                      className="transition-colors hover:bg-sky-50/35"
                      key={row.capability}
                    >
                      <th
                        scope="row"
                        className="px-2.5 py-2 font-medium text-slate-800"
                      >
                        {capabilityLabels[row.capability] ?? row.capability}
                      </th>
                      <td className="px-2.5">{number(row.requests)}</td>
                      <td className="px-2.5">{number(row.attempts)}</td>
                      <td className="px-2.5">{number(row.failed)}</td>
                      <td className="px-2.5">{number(row.wouldLimit)}</td>
                      <td className="px-2.5">{number(row.rejected)}</td>
                      <td className="px-2.5">
                        {row.measuredAttempts ? number(row.totalTokens) : "未知"}
                      </td>
                      <td className="px-2.5">
                        {row.measuredAttempts}/{row.attempts}
                      </td>
                      <td className="px-2.5">
                        {row.p95LatencyMs === null
                          ? "暂无"
                          : `${number(row.p95LatencyMs)} ms`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-muted-foreground text-sm">
                暂无本校外部 AI 调用记录。
              </p>
            )}
          </div>
        </div>
      </details>
    </section>
  );
}
