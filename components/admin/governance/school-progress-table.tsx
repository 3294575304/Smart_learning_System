"use client";
import { EvaluationBadge } from "@/components/accreditation/evaluation-status";
import {useSearchParams} from "next/navigation";
import { completionPercent } from "@/services/accreditation/course-scope";
import { reportStageLabel } from "@/services/accreditation/evaluation-scope";
import Link from "next/link";
import { useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import type { SchoolMajorOverview } from "@/services/accreditation/school-overview-types";

const link =
  "inline-flex min-h-8 items-center font-semibold text-sky-700 hover:underline";
function reportPhase(m: SchoolMajorOverview) {
  const c = m.activeCycle;
  if (!c) return m.ambiguousBatch ? "同名批次" : "未建批次";
  return ["已撤回", "已撤销发布"].includes(c.steps.reviewStage)
    ? c.steps.reviewStage
    : c.phase;
}

export function SchoolProgressTable({
  majors,
  college,
  batch,
  onOpen,
}: {
  majors: SchoolMajorOverview[];
  college?: string;
  batch: string;
  onOpen: (major: SchoolMajorOverview) => void;
}) {
  const search=useSearchParams();
  const restore=search?.get("scopeTab")==="progress";
  const [status, setStatus] = useState(restore?search?.get("scopeFilter")??"":"");
  const [query, setQuery] = useState(restore?search?.get("scopeQuery")??"":"");
  const visible = majors.filter(
    (m) =>
      (!status || reportPhase(m) === status) &&
      [m.name, m.collegeName, m.version, ...m.managers.map((t) => t.name)]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <h2 className="mr-auto text-sm font-semibold text-slate-900">
          {college || "全校"} · 各专业评价进度
          <span className="ml-2 text-xs font-normal text-slate-500">
            {visible.length} 个专业
          </span>
        </h2>
        <label className="flex max-w-full items-center gap-2 rounded-lg border border-slate-200 px-2.5 focus-within:border-sky-500">
          <Search size={14} aria-hidden />
          <input
            type="search"
            aria-label="搜索专业、学院或管理员"
            placeholder="搜索专业、学院或管理员"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-8 min-w-0 outline-none"
          />
        </label>
        <select
          value={status}
          aria-label="按达成度报告状态筛选专业"
          onChange={(e) => setStatus(e.target.value)}
          className="h-[34px] rounded-lg border border-slate-200 bg-white px-2"
        >
          <option value="">全部状态</option>
          {[
            "采集中",
            "已撤回",
            "已撤销发布",
            "院级审核",
            "已退回",
            "已发布",
            "已归档",
            "历史补录",
            "未建批次",
            "同名批次",
          ].map((x) => (
            <option key={x} value={x}>
              {x === "院级审核" ? "待院级审核" : reportStageLabel(x)}
            </option>
          ))}
        </select>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[44rem] text-left text-xs text-slate-700 tabular-nums">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              {[
                "专业 / 学院",
                "课程数据收集进度",
                "OBJ 映射",
                "报告状态",
                "正式最低值",
                "操作",
              ].map((t) => (
                <th
                  className="px-3 py-3 font-medium whitespace-nowrap first:rounded-l-lg last:rounded-r-lg last:text-right"
                  key={t}
                >
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {!visible.length && (
              <tr>
                <td colSpan={6} className="p-8 text-center">
                  {majors.length
                    ? "没有符合筛选条件的专业"
                    : "当前范围尚未建立专业"}
                </td>
              </tr>
            )}
            {visible.map((m) => {
              const c = m.activeCycle;
              const s = c?.steps;
              const historical = c?.phase === "历史补录";
              const value =
                !historical && s?.reportPublished ? c?.minimumAttainment : null;
              const reason = m.ambiguousBatch
                ? "存在同名批次，请在单专业核查中选择具体批次。"
                : "未建立该评价批次，请联系专业管理员创建。其他年级数据未计入。";
              return (
                <tr key={m.id} className="hover:bg-sky-50/50">
                  <td className="max-w-60 px-3 py-3.5">
                    <div className="font-bold text-slate-900">{m.name}</div>
                    <div className="mt-1 text-slate-500">
                      {m.collegeName} · {c?.name || batch}
                    </div>
                  </td>
                  {c && s ? (
                    <>
                      <td className="px-3 py-3">
                        {historical ? (
                          "仅汇总"
                        ) : s.totalCourses ? (
                          <>
                            {s.reportCount} / {s.totalCourses} 门
                            <div className="mt-1.5 h-1.5 w-24 max-w-full rounded-full bg-slate-100">
                              <div
                                className={
                                  "h-full rounded-full " +
                                  (s.reportCount === s.totalCourses
                                    ? "bg-sky-700"
                                    : "bg-amber-500")
                                }
                                style={{
                                  width:
                                    completionPercent(
                                      s.reportCount,
                                      s.totalCourses,
                                    ) + "%",
                                }}
                              />
                            </div>
                            {s.reportCount < s.totalCourses && (
                              <div className="mt-1.5">
                                待补齐 {s.totalCourses - s.reportCount} 门
                              </div>
                            )}
                            {c.returnedCourses > 0 && (
                              <div className="mt-1.5 text-amber-800">
                                需补正 {c.returnedCourses} 门
                              </div>
                            )}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {!historical && s.planUploaded && s.supportCount
                          ? s.validMappingCount + " / " + s.supportCount
                          : "—"}
                      </td>
                      <td className="px-3 py-3">
                        <EvaluationBadge
                          status={reportStageLabel(
                            s.reviewStage,
                            c.reviewProgress,
                          )}
                        />
                        {c.reportVersion ? <div className="mt-1 text-xs text-slate-600">V{c.reportVersion}{c.correctionProgress && " · 补正 "+c.correctionProgress}</div> : null}
                        {!!m.blockingAnomalyCount && (
                          <p className="mt-1 text-rose-700">
                            {m.blockingAnomalyCount} 项阻断
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {value != null ? (
                          <>
                            <b className="text-sm text-slate-900">
                              {value.toFixed(4)}
                            </b>
                            <p
                              className={
                                value < m.threshold
                                  ? "text-amber-800"
                                  : "text-slate-500"
                              }
                            >
                              {value < m.threshold ? "低于 " : "达标线 "}
                              {Number(m.threshold.toFixed(2)) === m.threshold
                                ? m.threshold.toFixed(2)
                                : m.threshold}
                            </p>
                          </>
                        ) : s.reportPublished ? (
                          "暂无正式值"
                        ) : c.phase === "历史补录" ? (
                          "—"
                        ) : (
                          "未发布"
                        )}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpen(m)}
                          className="mr-3 min-h-8 text-slate-600 hover:underline"
                        >
                          {historical ? "历史汇总" : "指标明细"}
                        </button>
                        <Link
                          prefetch={false}
                          className={link}
                          href={
                            "/admin/accreditation/approval?" +
                            new URLSearchParams({
                              workspaceId: m.id,
                              cycleId: c.id,
                              step: "5",
                            ...(c.phase==="已退回"?{review:"corrections"}:{}),
                            scopeTab:"progress",scopeFilter:status,scopeQuery:query,
                              from: "cockpit",
                              scopeBatch: batch,
                              scopeCollege: college ? m.collegeId : "ALL",
                            })
                          }
                        >
                          核查
                          <ChevronRight aria-hidden size={14} />
                        </Link>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="px-3">—</td>
                      <td className="px-3">—</td>
                      <td className="px-3">
                        <EvaluationBadge
                          status={m.ambiguousBatch ? "同名批次" : "未建批次"}
                        />
                      </td>
                      <td className="px-3">—</td>
                      <td className="px-3 text-right">
                        <details className="ml-auto max-w-36">
                          <summary className="cursor-pointer font-medium text-sky-700">
                            查看原因
                          </summary>
                          <p className="mt-1 text-left leading-5 text-slate-600">
                            {reason}
                          </p>
                        </details>
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
