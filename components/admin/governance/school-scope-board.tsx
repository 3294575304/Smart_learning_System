"use client";
import Link from "next/link";
import {useSearchParams} from "next/navigation";
import { useState } from "react";
import {
  ArrowRight,
  ClipboardList,
  FileCheck2,
  GraduationCap,
} from "lucide-react";
import {
  CollectionMetric,
  SummaryMetric,
} from "@/components/accreditation/course-data-overview";
import {
  completionLabel,
  completionPercent,
} from "@/services/accreditation/course-scope";
import {
  schoolScopeTotals,
  type SchoolMajorOverview as Major,
  type SchoolCollegeOverview as College,
  type SchoolComplianceAnomaly as Anomaly,
} from "@/services/accreditation/school-overview-types";
import type { GrantTarget } from "./governance-action-modals";
import { SchoolProgressTable } from "./school-progress-table";

const link =
  "inline-flex items-center gap-1 py-1.5 font-semibold text-sky-700 hover:underline";
const empty = "py-10 text-center text-sm text-slate-500";
const rate = (count: number, total: number) =>
  total ? completionPercent(count, total).toFixed(1) + "%" : "—";
const labels = ["专业进度", "院际对比", "正式达成度", "监管预警"] as const;
const priority = [
  "院级审核",
  "已退回",
  "采集中",
  "已发布",
  "已归档",
  "历史补录",
  "未建批次",
];

type Props = {
  colleges: College[];
  anomalies: Anomaly[];
  batch: string;
  collegeId: string;
  onOpen: (m: Major, id?: string) => void;
  onCollege: (id: string) => void;
  onGrant: (target: GrantTarget) => void;
};
export function SchoolScopeBoard({
  colleges,
  anomalies,
  batch,
  collegeId,
  onOpen,
  onCollege,
  onGrant,
}: Props) {
  const search=useSearchParams();
  const [tab, setTab] = useState<(typeof labels)[number]>(search?.get("scopeTab")==="alerts"?"监管预警":"专业进度");
  const majors = colleges
    .flatMap((c) => c.majors)
    .sort(
      (a, b) =>
        priority.indexOf(a.activeCycle?.phase ?? "未建批次") -
        priority.indexOf(b.activeCycle?.phase ?? "未建批次"),
    );
  const formal = majors
    .flatMap((m) => {
      const c = m.activeCycle;
      return c?.phase !== "历史补录" &&
        c?.steps.reportPublished &&
        c.minimumAttainment != null
        ? [{ m, value: c.minimumAttainment }]
        : [];
    })
    .sort((a, b) => a.value - a.m.threshold - (b.value - b.m.threshold));
  const t = schoolScopeTotals(colleges, anomalies);
  const ambiguous = majors.filter((m) => m.ambiguousBatch).length;
  const scopeNotes = [
    t.missingCount > ambiguous &&
      "未建批次 " + (t.missingCount - ambiguous) + " 个",
    ambiguous > 0 && "同名待匹配 " + ambiguous + " 个",
    t.historicalCount > 0 && "历史补录 " + t.historicalCount + " 个",
  ]
    .filter(Boolean)
    .join(" · ");
  const gaps = [
    t.missingCourses > 0 && "待补齐 " + t.missingCourses + " 门次",
    t.correctionCourses > 0 && "需补正 " + t.correctionCourses + " 门次",
  ]
    .filter(Boolean)
    .join(" · ");
  const counts = [
    majors.length,
    colleges.length,
    formal.length,
    anomalies.length,
  ];
  const origin = new URLSearchParams({ from: "cockpit", cycleName: batch, collegeId });
  const compliance = "/admin/governance/compliance?" + origin;
  return (
    <div className="min-w-0 space-y-4 text-xs text-slate-600">
      <section
        aria-label="评价批次概况"
        className="grid grid-cols-2 rounded-xl border border-slate-200 bg-white shadow-xs lg:grid-cols-4 lg:py-4"
      >
        <SummaryMetric
          icon={GraduationCap}
          title="参评专业"
          note={scopeNotes || `共 ${t.collegeCount} 个学院`}
        >
          {t.participatingCount} <span className="text-sm font-medium">个</span>
        </SummaryMetric>
        <CollectionMetric
          count={t.receivedCourses}
          total={t.totalCourses}
          unit="门次"
        />
        <SummaryMetric
          icon={ClipboardList}
          title="待院级审核报告"
          tone={t.pendingReports ? "text-sky-700" : "text-slate-900"}
          note={
            t.returnedReports
              ? `已退回 ${t.returnedReports} 份`
              : "暂无退回报告"
          }
        >
          {t.pendingReports} <span className="text-sm font-medium">份</span>
        </SummaryMetric>
        <SummaryMetric
          icon={FileCheck2}
          title="已发布报告"
          tone={t.publishedCount ? "text-emerald-700" : "text-slate-900"}
          note={
            `发布覆盖率 ${rate(t.publishedCount, t.expectedCount)}` +
            (t.archivedCount ? ` · 含归档 ${t.archivedCount} 份` : "")
          }
        >
          {t.publishedCount} <span className="text-sm font-medium">份</span>
        </SummaryMetric>
        {gaps && (
          <p className="col-span-full mx-4 border-t border-slate-100 py-2.5 sm:mx-5 lg:mt-3 lg:pb-0">
            课程数据 · {gaps}
          </p>
        )}
      </section>
      <section className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-xs">
        <div
          className="grid grid-cols-2 gap-x-3 border-b border-slate-200 px-4 sm:flex sm:gap-x-5 sm:px-5"
          role="group"
          aria-label="校级监管视图"
        >
          {labels.map((name, i) => (
            <button
              key={name}
              type="button"
              aria-pressed={tab === name}
              onClick={() => setTab(name)}
              className={
                "relative flex items-center gap-1.5 py-3.5 text-[13px] font-semibold whitespace-nowrap " +
                (tab === name
                  ? "text-sky-700 after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:rounded-t after:bg-sky-600"
                  : "hover:text-sky-800")
              }
            >
              {name}
              <span
                className={
                  "rounded-md px-1.5 py-0.5 text-[11px] " +
                  (i === 3 && t.blockingAnomalyCount
                    ? "bg-rose-50 text-rose-700"
                    : "bg-slate-100 text-slate-600")
                }
              >
                {counts[i]}
              </span>
            </button>
          ))}
        </div>
        <div className="min-w-0 p-3 sm:p-5">
          {tab === "专业进度" && (
            <SchoolProgressTable
              key={collegeId + ":" + batch}
              majors={majors}
              college={collegeId === "ALL" ? undefined : colleges[0]?.name}
              batch={batch}
              onOpen={onOpen}
            />
          )}
          {tab === "院际对比" && (
            <CollegeComparison
              colleges={colleges}
              onFocus={(id) => {
                onCollege(id);
                setTab("专业进度");
              }}
            />
          )}
          {tab === "正式达成度" && (
            <>
              <p className="mb-2 leading-5">
                按最低达成度与本专业达标线的差值排序。虚线为各专业达标线，仅显示已发布或已归档且有正式结果的批次。
              </p>
              {!formal.length && <p className={empty}>当前范围暂无正式结果</p>}
              {formal.map(({ m, value }) => {
                const gap = value - m.threshold;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onOpen(m)}
                    className="grid w-full grid-cols-2 items-center gap-3 border-b border-slate-100 px-2 py-4 text-left tabular-nums hover:bg-slate-50 md:grid-cols-[minmax(9rem,1fr)_2fr_8rem_8rem_5rem]"
                  >
                    <span>
                      <strong className="block text-sm text-slate-900">
                        {m.name}
                      </strong>
                      {m.collegeName} · {m.activeCycle?.name}
                    </span>
                    <span className="relative h-3 rounded bg-slate-100">
                      <span
                        className={
                          "block h-full rounded " +
                          (gap < 0 ? "bg-amber-500" : "bg-sky-600")
                        }
                        style={{ width: value * 100 + "%" }}
                      />
                      <span
                        className="absolute -top-1.5 h-6 border-l-2 border-dashed border-rose-700"
                        style={{ left: m.threshold * 100 + "%" }}
                      />
                    </span>
                    <span>
                      <b className="block text-base text-slate-900">
                        {value.toFixed(4)}
                      </b>
                      达标线 {m.threshold}
                    </span>
                    <span
                      className={
                        gap < 0 ? "text-amber-800" : "text-emerald-700"
                      }
                    >
                      {gap < 0 ? "低于 " : "达标 +"}
                      {Math.abs(gap).toFixed(4)}
                    </span>
                    <span className={link}>指标明细</span>
                  </button>
                );
              })}
            </>
          )}
          {tab === "监管预警" && (
            <WarningList
              key={collegeId + ":" + batch}
              batch={batch}
              collegeId={collegeId}
              colleges={colleges}
              majors={majors}
              anomalies={anomalies}
              onOpen={onOpen}
              onGrant={onGrant}
            />
          )}
          {(tab === "院际对比" || tab === "专业进度") && (
            <p className="mt-2 text-slate-500 md:hidden">
              左右滑动表格查看更多
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 border-t border-slate-100 pt-2 leading-5">
            <span>
              {tab === "监管预警"
                ? "材料提示不阻断发布，授权预警按当前组织统计。"
                : tab === "院际对比"
                  ? "发布覆盖率按应评专业计算，参评专业发布率只计已匹配的参评专业。历史补录不计入两项比率。"
                  : "同一专业、同一批次内支撑课去重。历史补录不计入参评和发布统计。"}
            </span>
            {tab === "监管预警" ? (
              <Link className={link} href={compliance}>
                评价合规检查 <ArrowRight size={14} />
              </Link>
            ) : (
              <button
                type="button"
                className={link}
                onClick={() =>
                  setTab(tab === "专业进度" ? "院际对比" : "专业进度")
                }
              >
                {tab === "专业进度" ? "查看院际对比" : "返回专业进度"}
                <ArrowRight size={14} />
              </button>
            )}
          </div>
        </div>
      </section>
      <div className="flex flex-wrap items-center gap-x-5 px-1">
        <Link className={link} href={"/admin/governance/organization?" + origin}>
          学院与专业架构
        </Link>
        <Link className={link} href={"/admin/governance/grants?" + origin}>
          分级授权 {t.grantSlotsFilled} / {t.grantSlotsTotal}
        </Link>
        <Link className={link} href={compliance}>
          评价合规检查
        </Link>
      </div>
    </div>
  );
}

function CollegeComparison({
  colleges,
  onFocus,
}: {
  colleges: College[];
  onFocus: (id: string) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[60rem] text-left tabular-nums">
        <thead>
          <tr className="bg-slate-50">
            {[
              "学院",
              "参评 / 应评专业",
              "未建 / 待匹配",
              "课程数据收集进度",
              "待院级审核报告",
              "已发布报告",
              "发布覆盖率",
              "参评专业发布率",
              "操作",
            ].map((n) => (
              <th key={n} className="p-3 font-medium last:text-right">
                {n}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {!colleges.length && (
            <tr>
              <td colSpan={9} className={empty}>
                暂无学院
              </td>
            </tr>
          )}
          {colleges.map((c) => {
            const t = schoolScopeTotals([c], []);
            return (
              <tr key={c.id}>
                <th className="p-3 text-slate-900">{c.name}</th>
                <td className="p-3">
                  {t.participatingCount} / {t.expectedCount}
                  {t.historicalCount > 0 && (
                    <div>历史补录 {t.historicalCount} 个</div>
                  )}
                </td>
                <td className="p-3">{t.missingCount}</td>
                <td className="p-3">
                  {completionLabel(t.receivedCourses, t.totalCourses)}
                  <div>
                    {t.receivedCourses} / {t.totalCourses} 门次
                  </div>
                </td>
                <td className="p-3">{t.pendingReports} 份</td>
                <td className="p-3">{t.publishedCount} 份</td>
                {[t.expectedCount, t.participatingCount].map((total, index) => (
                  <td key={index} className="p-3">
                    <b className={index ? "" : "text-sky-700"}>
                      {rate(t.publishedCount, total)}
                    </b>
                    {total > 0 && (
                      <div>
                        {t.publishedCount} / {total}
                      </div>
                    )}
                  </td>
                ))}
                <td className="p-3 text-right">
                  <button
                    className={link}
                    type="button"
                    onClick={() => onFocus(c.id)}
                  >
                    查看专业
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function category(a: Anomaly) {
  if (a.kind === "OPTIONAL_MATERIALS" || a.kind==="SYLLABUS_MISSING") return "材料提示";
  if (a.severity === "GOVERNANCE") return "授权预警";
  if (a.severity === "BLOCKING") return "材料阻断";
  return a.kind === "ATTAINMENT_BELOW_THRESHOLD" ? "持续改进" : "历史核对";
}
function WarningList({
  batch,
  collegeId,
  colleges,
  majors,
  anomalies,
  onOpen,
  onGrant,
}: Pick<
  Props,
  "batch" | "collegeId" | "colleges" | "anomalies" | "onOpen" | "onGrant"
> & {
  majors: Major[];
}) {
  const search=useSearchParams();
  const restored=search?.get("scopeFilter");
  const [type, setType] = useState(search?.get("scopeTab")==="alerts"&&restored&&anomalies.some(a=>category(a)===restored)?restored:"全部");
  const list = anomalies.filter((a) => type === "全部" || category(a) === type);
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2">
        {[
          "全部",
          "材料阻断",
          "材料提示",
          "持续改进",
          "历史核对",
          "授权预警",
        ].map((n) => {
          const count =
            n === "全部"
              ? anomalies.length
              : anomalies.filter((a) => category(a) === n).length;
          if (!count && n === "历史核对") return null;
          return (
            <button
              key={n}
              type="button"
              aria-pressed={type === n}
              onClick={() => setType(n)}
              className={
                "rounded-lg px-3 py-2 font-semibold " +
                (type === n
                  ? "bg-sky-700 text-white"
                  : "bg-slate-50 hover:bg-sky-50")
              }
            >
              {n} {count}
            </button>
          );
        })}
      </div>
      {!list.length && <p className={empty}>当前范围没有此类预警</p>}
      {list.map((a) => {
        const m = majors.find((v) => v.id === a.workspaceId);
        const college = colleges.find((v) => v.id === a.collegeId);
        return (
          <div
            className="flex flex-wrap items-center gap-3 border-t border-slate-100 py-3"
            key={a.id}
          >
            <span
              className={
                "rounded-md px-2 py-1 font-medium " +
                (a.severity === "BLOCKING"
                  ? "bg-rose-50 text-rose-800"
                  : a.kind === "OPTIONAL_MATERIALS"
                    ? "bg-slate-100"
                    : "bg-amber-50 text-amber-800")
              }
            >
              {category(a)}
            </span>
            <div className="min-w-48 flex-1 leading-5">
              <b className="text-slate-900">{a.title}</b> · {a.collegeName}{" "}
              {a.cycleName}
              <p className="break-words">{a.detail}</p>
            </div>
            {a.severity === "GOVERNANCE" && college ? (
              <button
                className={link}
                type="button"
                onClick={() =>
                  onGrant(
                    m
                      ? { kind: "major", major: m }
                      : { kind: "college", college },
                  )
                }
              >
                授权
              </button>
            ) : m && a.cycleId ? (
              <Link
                className={link}
                prefetch={false}
                href={
                  "/admin/accreditation/approval?" +
                  new URLSearchParams({
                    workspaceId: m.id,
                    cycleId: a.cycleId,
                    step: String(a.step ?? 4),
                    ...(a.courseName?{course:a.courseName}:{}),
                    ...(a.pointId?{pointId:a.pointId}:{}),
                    scopeTab:"alerts",scopeFilter:type,
                    from: "cockpit",
                    scopeBatch: batch,
                    scopeCollege: collegeId,
                  })
                }
              >
                核查
              </Link>
            ) : null}
            {m && a.pointId && (
              <button
                className={link}
                type="button"
                onClick={() => onOpen(m, a.pointId)}
              >
                定位指标
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}
