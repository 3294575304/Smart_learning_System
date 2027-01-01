"use client";
import { EvaluationBadge } from "./evaluation-status";

import { useRef, useState } from "react";
import { Download, FilePlus2 } from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
import type { Report } from "@/services/accreditation/calculation.mjs";
import type { Cycle, State } from "@/services/accreditation/schemas";
import { formatAttainment as fmt } from "@/services/accreditation/helpers";

const titles = {
  draft: "评价报告草稿",
  submitted: "评价报告送审稿",
  published: "评价报告预览",
  historical: "历史评价报告",
};
export type ReportPreviewVariant = keyof typeof titles;
type Props = {
  state: State;
  cycle: Cycle;
  report: Report;
  variant: ReportPreviewVariant;
};
type Point = Report["points"][number];
const chapters = [
  "评价概况",
  "毕业要求达成情况",
  "未达标项分析",
  "持续改进建议",
  "指标点与支撑课程",
];
const heading =
  "mb-2 border-l-[3px] border-sky-700 pl-2 text-sm font-bold text-sky-900";
const table =
  "mt-3 w-full text-right text-xs leading-5 [&_td]:px-1 [&_td]:py-1.5 [&_td]:align-top [&_th]:px-1 [&_th]:py-1.5 [&_tr]:border-b [&_tr]:border-slate-200 [&_thead]:bg-slate-100 [&_thead]:text-slate-700";
const button =
  "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500";
const percent = (n: number) => Number((n * 100).toFixed(6)) + "%";

function sourceLabel({ cycle, variant }: Props) {
  const version = cycle.attainment?.version;
  const label = {
    draft: "试算草稿",
    submitted: "送审稿",
    published: cycle.locked ? "已归档" : "已发布",
    historical: "历史补录",
  }[variant];
  return version && variant !== "draft" ? label + " V" + version : label;
}

function PointEvidence({
  point,
  planPoint,
}: {
  point: Point;
  planPoint?: State["points"][number];
}) {
  return (
    <div className="mt-3 break-inside-avoid">
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <strong className="text-slate-900">指标点 {point.id}</strong>
        <b className="text-sky-900">{fmt(point.value)}</b>
      </div>
      <p>{point.description}</p>
      {point.details.length ? (
        <table
          className={table}
          aria-label={"指标点 " + point.id + " 课程支撑明细"}
        >
          <thead>
            <tr>
              <th className="text-left">支撑课程</th>
              <th>OBJ</th>
              <th>达成度</th>
              <th>权重</th>
              <th className="hidden sm:table-cell">加权贡献</th>
            </tr>
          </thead>
          <tbody>
            {point.details.map((detail) => {
              // 旧报告可能有多个目标。直接展示报告记录的综合值，不重新套用单目标规则。
              const goals =
                "goals" in detail && Array.isArray(detail.goals)
                  ? (detail.goals as { id: string; weight: number }[])
                  : (planPoint?.supports.find((s) => s.course === detail.course)
                      ?.goals ?? []);
              return (
                <tr key={detail.course}>
                  <td className="text-left wrap-anywhere">{detail.course}</td>
                  <td className="wrap-anywhere">
                    {goals.length
                      ? goals.map((g) => (
                          <div key={g.id}>
                            {g.id}
                            {goals.length > 1
                              ? " (" + percent(g.weight) + ")"
                              : ""}
                          </div>
                        ))
                      : "—"}
                  </td>
                  <td className="whitespace-nowrap">
                    {fmt(detail.value, 4, "—")}
                  </td>
                  <td className="whitespace-nowrap">
                    {percent(detail.weight)}
                  </td>
                  <td className="hidden sm:table-cell">
                    {detail.value == null
                      ? "—"
                      : fmt(detail.value * detail.weight)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="text-xs text-slate-500">该指标点未记录支撑课程明细。</p>
      )}
      {!!point.issues.length && (
        <p className="mt-2 text-xs text-amber-800">{point.issues.join("；")}</p>
      )}
    </div>
  );
}

export function EvaluationReportDocument(props: Props) {
  const { cycle, state, variant } = props;
  const frozen = variant === "published" || variant === "historical";
  const report = (frozen && cycle.archivedReport) || props.report;
  const plan =
    cycle.snapshot?.plan ??
    cycle.plan ??
    (variant === "historical" ? undefined : state);
  const threshold = plan?.threshold;
  const { requirements, points } = report;
  const missing = requirements.filter((r) => r.value == null);
  const low = requirements.filter(
    (r) => threshold != null && r.value != null && r.value < threshold,
  );
  const lowPoints =
    threshold == null
      ? []
      : points.filter((p) => p.value != null && p.value < threshold);
  const byId = new Map(plan?.points.map((p) => [p.id, p]));
  const courseCount = new Set(
    points.flatMap((p) => p.details.map((d) => d.course)),
  ).size;
  const [include, setInclude] = useState(true);
  const [active, setActive] = useState(0);
  const well = useRef<HTMLDivElement>(null);
  const steps = chapters.slice(0, include && points.length ? 5 : 4);
  const show = (i: number) => {
    const pane = well.current;
    const section = pane?.querySelectorAll("section")[i];
    if (!pane || !section) return;
    pane.scrollTop = i
      ? pane.scrollTop +
        section.getBoundingClientRect().top -
        pane.getBoundingClientRect().top -
        20
      : 0;
    setActive(i);
  };
  const pointTable = (point: Point, explain: boolean) => (
    <div key={point.id}>
      <PointEvidence point={point} planPoint={byId.get(point.id)} />
      {explain &&
        point.value != null &&
        point.details.length > 0 &&
        point.details.every((detail) => detail.value != null) && (
          <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
            <b>指标点 {point.id} 达成度　</b>
            {point.details
              .map((d) => fmt(d.value) + " × " + percent(d.weight))
              .join(" + ") +
              " = " +
              fmt(point.value)}
          </p>
        )}
    </div>
  );
  const stamp = frozen
    ? cycle.snapshot?.publishedAt
    : variant === "submitted"
      ? cycle.attainment?.submittedAt
      : undefined;
  const versions = cycle.sourceVersions;
  const importedVersion =
    variant === "historical" &&
    versions &&
    typeof versions === "object" &&
    "planVersion" in versions &&
    typeof versions.planVersion === "string"
      ? versions.planVersion
      : undefined;
  const version = plan?.version ?? cycle.planVersion ?? importedVersion;
  return (
    <div className="-mx-5 -my-4 flex h-[min(68dvh,760px)] min-h-52 flex-col md:flex-row">
      <aside className="shrink-0 overflow-y-auto overscroll-contain border-b border-slate-200 p-2 md:w-48 md:border-r md:border-b-0 md:p-4">
        <h4 className="mb-3 hidden px-2 text-sm font-bold md:block">
          报告目录
        </h4>
        <nav
          aria-label="报告目录"
          className="flex gap-1 overflow-x-auto overscroll-contain md:flex-col"
        >
          {steps.map((s, i) => (
            <button
              type="button"
              key={s}
              aria-current={active === i ? "true" : undefined}
              onClick={() => show(i)}
              className={
                "inline-flex min-h-9 shrink-0 items-center gap-2 rounded-lg px-2 text-left text-xs focus-visible:outline-offset-[-2px] " +
                (active === i
                  ? "bg-sky-50 font-semibold text-sky-800"
                  : "text-slate-700 hover:bg-slate-50")
              }
            >
              <span>{i === 4 ? "附录" : "0" + (i + 1)}</span>
              {s}
            </button>
          ))}
        </nav>
        {!!points.length && (
          <label className="mt-1 flex cursor-pointer items-center gap-2 px-2 py-1.5 text-xs text-slate-700 md:mt-4 md:border-t md:border-slate-200 md:pt-4">
            <input
              type="checkbox"
              className="size-4 accent-sky-700"
              checked={include}
              onChange={(e) => {
                if (active === 4) show(3);
                setInclude(e.target.checked);
              }}
            />
            包含支撑明细附录
          </label>
        )}
      </aside>
      <div
        className="min-w-0 flex-1 overflow-y-auto overscroll-contain bg-slate-100 md:p-4"
        role="region"
        tabIndex={0}
        aria-label="评价报告正文"
        ref={well}
        onScroll={(e) => {
          const pane = e.currentTarget;
          const top = pane.getBoundingClientRect().top;
          let i = 0;
          pane.querySelectorAll("section").forEach((el, k) => {
            if (el.getBoundingClientRect().top <= top + 64) i = k;
          });
          setActive(i);
        }}
      >
        <article className="bg-white p-4 text-[13px] leading-6 wrap-anywhere text-slate-700 tabular-nums shadow-sm md:p-7 [&_section]:mt-6">
          <div className="flex flex-wrap items-center justify-between gap-1 border-b border-sky-900 pb-2 text-xs text-slate-600">
            <span>本科教学质量评价</span>
            <EvaluationBadge status={sourceLabel(props)} />
          </div>
          <h3 className="mt-5 text-center text-lg font-bold text-slate-900">
            {plan?.name || state.name}专业毕业要求达成度评价报告
          </h3>
          <p className="mt-2 text-center text-xs text-slate-600">
            {cycle.name}
            {version && " · " + version + "培养方案"}
            {stamp &&
              " · " +
                (frozen ? "发布于" : "提交于") +
                new Date(stamp).toLocaleDateString("zh-CN")}
          </p>
          <section>
            <h4 className={heading}>一、评价概况</h4>
            <p>
              本次评价共 {requirements.length} 项毕业要求
              {points.length ? "、" + points.length + " 个指标点" : ""}
              {courseCount ? "、" + courseCount + " 门支撑课程" : ""}。
              {points.length
                ? "每项毕业要求取所属指标点的最低值。"
                : "本版结果未记录指标点及课程明细。"}
              {threshold != null
                ? "达标阈值为 " + fmt(threshold) + "。"
                : "本版未记录达标阈值，仅展示原始得分。"}
            </p>
            <p className="mt-3 rounded-lg bg-sky-50 p-3 text-sky-950">
              <b>评价结论　</b>
              {threshold == null
                ? "无法判定达标情况。"
                : requirements.length
                  ? requirements.length -
                    low.length -
                    missing.length +
                    " 项达标，" +
                    low.length +
                    " 项未达标。"
                  : "暂无评价结果。"}
              {!!missing.length &&
                missing.length + " 项待完成，缺失值不按零分计算。"}
              {!frozen && "本版未经学院发布，仅供核对。"}
            </p>
          </section>
          <section>
            <h4 className={heading}>二、毕业要求达成情况</h4>
            <table className={table} aria-label="毕业要求达成情况">
              <thead>
                <tr>
                  <th className="text-left">毕业要求</th>
                  <th className="hidden w-[24%] text-left sm:table-cell">
                    达成度分布
                  </th>
                  <th className="hidden sm:table-cell">最低指标点</th>
                  <th>达成度</th>
                  <th>结论</th>
                </tr>
              </thead>
              <tbody>
                {requirements.map((r) => {
                  const below = low.includes(r);
                  return (
                    <tr
                      key={r.id}
                      className={below ? "bg-amber-50 text-amber-900" : ""}
                    >
                      <td className="text-left">
                        {r.id}　{r.name}
                        {!!r.minimum.length && (
                          <span className="block text-[11px] text-slate-600 sm:hidden">
                            最低指标点 {r.minimum.join("、")}
                          </span>
                        )}
                      </td>
                      <td className="hidden align-middle! sm:table-cell">
                        {r.value != null && (
                          <div
                            className="relative h-1.5 rounded-full bg-slate-100"
                            aria-hidden
                          >
                            <div
                              className={
                                "h-full rounded-full " +
                                (below ? "bg-orange-400" : "bg-sky-600")
                              }
                              style={{ width: r.value * 100 + "%" }}
                            />
                            {threshold != null && (
                              <span
                                className="absolute -top-1 h-3.5 w-px bg-slate-600"
                                style={{ left: threshold * 100 + "%" }}
                              />
                            )}
                          </div>
                        )}
                      </td>
                      <td className="hidden sm:table-cell">
                        {r.minimum.join("、") || "—"}
                      </td>
                      <td className="font-semibold whitespace-nowrap">
                        {fmt(r.value, 4, "—")}
                      </td>
                      <td
                        className={
                          "whitespace-nowrap " +
                          (r.value != null && threshold != null && !below
                            ? "text-emerald-700"
                            : "")
                        }
                      >
                        {r.value == null
                          ? "待完成"
                          : threshold == null
                            ? "—"
                            : below
                              ? "未达标"
                              : "达标"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-slate-500">
              {threshold != null && (
                <span className="hidden sm:inline">竖线表示达标阈值。</span>
              )}
              结果按原始精度计算，达成度显示四位小数。
            </p>
          </section>
          <section>
            <h4 className={heading}>三、未达标项分析</h4>
            {threshold == null ? (
              <p>缺少本版阈值，无法识别未达标项。</p>
            ) : !low.length && !lowPoints.length ? (
              <p>当前已出分项中未发现未达标项。</p>
            ) : (
              <>
                {low.map((r) => (
                  <p
                    key={r.id}
                    className="my-2 rounded-lg bg-amber-50 p-3 text-amber-900"
                  >
                    毕业要求 {r.id}「{r.name}」达成度为 {fmt(r.value)}
                    ，比达标线低 {fmt(threshold - Number(r.value))}。
                    {r.minimum.length
                      ? "最低指标点为 " + r.minimum.join("、") + "。"
                      : "未记录最低指标点。"}
                  </p>
                ))}
                {lowPoints.map((p) => pointTable(p, true))}
                <p className="mt-2 text-xs text-slate-600">
                  具体原因需结合课程质量报告、考核任务和评分记录核实。
                </p>
              </>
            )}
          </section>
          <section>
            <h4 className={heading}>四、持续改进建议</h4>
            {(low.length > 0 || lowPoints.length > 0) && (
              <p>
                建议专业组优先复核
                {lowPoints.length
                  ? "指标点 " +
                    lowPoints.map((p) => p.id).join("、") +
                    " 对应的考核任务与评分细则"
                  : "未达标要求的原始评价材料"}
                ，核实原因后调整教学安排，并在下一轮评价中复查。
              </p>
            )}
            {!!missing.length && (
              <p>
                建议补齐{missing.map((r) => "「" + r.name + "」").join("、")}
                的支撑材料后再评价。
              </p>
            )}
            {!missing.length && !low.length && !lowPoints.length && (
              <p>
                {threshold == null
                  ? "建议查阅原始评价标准后再制定改进计划。"
                  : "建议在下一轮评价中复查各项毕业要求的最低指标点，跟踪达成度变化。"}
              </p>
            )}
          </section>
          {include && !!points.length && (
            <section>
              <h4 className={heading}>附录　指标点与支撑课程</h4>
              <p className="text-xs text-slate-600">
                达成度列为该课程对本指标点的支撑得分。历史多目标记录保留原有综合得分，括号内为原目标权重。
              </p>
              {points.map((p) => pointTable(p, false))}
            </section>
          )}
        </article>
      </div>
    </div>
  );
}

export function EvaluationReportPreview({
  onClose,
  ...props
}: Props & { onClose: () => void }) {
  const published = props.variant === "published";
  return (
    <AdminModal
      open
      size="2xl"
      title={titles[props.variant]}
      onClose={onClose}
      footer={
        <>
          {published && (
            <>
              <span className="mr-auto text-xs text-slate-600">
                生成与下载暂未开放
              </span>
              <button type="button" disabled className={button}>
                <FilePlus2 className="size-4" />
                生成评价报告
              </button>
              <button type="button" disabled className={button}>
                <Download className="size-4" />
                下载报告
              </button>
            </>
          )}
          <button type="button" className={button} onClick={onClose}>
            关闭
          </button>
        </>
      }
    >
      <EvaluationReportDocument {...props} />
    </AdminModal>
  );
}
