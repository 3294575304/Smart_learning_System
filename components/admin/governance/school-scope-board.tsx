"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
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
  const [tab, setTab] = useState<(typeof labels)[number]>("专业进度");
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
      return c?.steps.reportPublished && c.minimumAttainment != null
        ? [{ m, value: c.minimumAttainment }]
        : [];
    })
    .sort((a, b) => a.value - a.m.threshold - (b.value - b.m.threshold));
  const t = schoolScopeTotals(colleges, anomalies);
  const built = t.majorCount - t.missingCount;
  const ambiguous = majors.filter((m) => m.ambiguousBatch).length;
  const stats = [
    {
      name: "已建批次 / 应评专业",
      value: built,
      unit: "/ " + t.majorCount + " 个",
      caption:
        "未建批次 " +
        (t.missingCount - ambiguous) +
        " 个" +
        (ambiguous ? " · 同名待选 " + ambiguous + " 个" : ""),
    },
    {
      name: "支撑课报送率",
      value: completionLabel(t.receivedCourses, t.totalCourses),
      color: "text-sky-700",
      caption: t.totalCourses
        ? t.receivedCourses +
          " / " +
          t.totalCourses +
          " 门次 · 缺 " +
          (t.totalCourses - t.receivedCourses)
        : "暂无支撑课程",
    },
    {
      name: "待院级审核报告",
      value: t.pendingReports,
      unit: "份",
      caption: "已退回待补正 " + t.returnedReports + " 份",
      color: t.pendingReports ? "text-amber-700" : "",
    },
    {
      name: "发布覆盖率",
      value: rate(t.publishedCount, t.majorCount),
      caption: t.publishedCount + " / " + t.majorCount + " 个专业 · 含归档",
    },
  ];
  const counts = [
    majors.length,
    colleges.length,
    formal.length,
    anomalies.length,
  ];
  const compliance =
    "/admin/governance/compliance?" +
    new URLSearchParams({ cycleName: batch, collegeId });
  return (
    <div className="min-w-0 space-y-4 text-xs text-slate-600">
      <dl
        aria-label="评价批次概况"
        className="grid grid-cols-2 gap-y-5 rounded-xl border border-slate-200 bg-white py-5 shadow-xs lg:grid-cols-4"
      >
        {stats.map((stat) => (
          <div
            key={stat.name}
            className="border-slate-200 px-4 even:border-l sm:px-5 lg:border-l lg:first:border-l-0"
          >
            <dt className="font-semibold text-slate-700">{stat.name}</dt>
            <dd className="my-1.5 flex flex-wrap items-baseline gap-1.5 tabular-nums">
              <b
                className={
                  "text-2xl tracking-tight " + (stat.color || "text-slate-900")
                }
              >
                {stat.value}
              </b>
              {stat.unit}
            </dd>
            <dd className="leading-5">{stat.caption}</dd>
          </div>
        ))}
      </dl>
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
              colleges={colleges}
              majors={majors}
              anomalies={anomalies}
              onOpen={onOpen}
              onGrant={onGrant}
            />
          )}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 border-t border-slate-100 pt-2 leading-5">
            <span>
              {tab === "监管预警"
                ? "材料提示不阻断发布，授权预警按当前组织统计。"
                : "同一专业、同一批次内支撑课去重。发布覆盖率按全部应评专业计算。"}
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
        <Link className={link} href="/admin/governance/organization">
          学院与专业架构
        </Link>
        <Link className={link} href="/admin/governance/grants">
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
      <table className="w-full min-w-[42rem] text-left tabular-nums">
        <thead>
          <tr className="bg-slate-50">
            {[
              "学院",
              "应评专业",
              "未建 / 待匹配",
              "支撑课报送",
              "发布覆盖率",
              "已建批次内发布率",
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
              <td colSpan={7} className={empty}>
                暂无学院
              </td>
            </tr>
          )}
          {colleges.map((c) => {
            const t = schoolScopeTotals([c], []);
            const built = t.majorCount - t.missingCount;
            return (
              <tr key={c.id}>
                <th className="p-3 text-slate-900">{c.name}</th>
                <td className="p-3">{t.majorCount}</td>
                <td className="p-3">{t.missingCount}</td>
                <td className="p-3">
                  {completionLabel(t.receivedCourses, t.totalCourses)}
                  <div>
                    {t.receivedCourses} / {t.totalCourses} 门次
                  </div>
                </td>
                {[t.majorCount, built].map((total, index) => (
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
  if (a.kind === "OPTIONAL_MATERIALS") return "材料提示";
  if (a.severity === "GOVERNANCE") return "授权预警";
  if (a.severity === "BLOCKING") return "材料阻断";
  return a.kind === "ATTAINMENT_BELOW_THRESHOLD" ? "持续改进" : "历史核对";
}
function WarningList({
  colleges,
  majors,
  anomalies,
  onOpen,
  onGrant,
}: Pick<Props, "colleges" | "anomalies" | "onOpen" | "onGrant"> & {
  majors: Major[];
}) {
  const [type, setType] = useState("全部");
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
                    from: "cockpit",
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
