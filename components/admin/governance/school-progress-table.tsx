"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import type { SchoolMajorOverview } from "@/services/accreditation/school-overview-types";

function Progress({ count, total }: { count: number; total: number }) {
  if (!total) return <span>—</span>;
  return (
    <div className="min-w-16 tabular-nums">
      {count} / {total}
      <div className="mt-1 h-1.5 rounded-full bg-slate-100">
        <div
          className={
            "h-full rounded-full " +
            (count === total ? "bg-emerald-600" : "bg-sky-600")
          }
          style={{ width: (100 * count) / total + "%" }}
        />
      </div>
    </div>
  );
}

export function SchoolProgressTable({
  majors,
  college,
  batch: selectedCycleName,
  onOpen: openMajorDrill,
}: {
  majors: SchoolMajorOverview[];
  college?: string;
  batch: string;
  onOpen: (major: SchoolMajorOverview) => void;
}) {
  const [status, setStatus] = useState("");
  const summary = majors.flatMap((m) =>
    m.activeCycle ? [m.activeCycle.steps] : [],
  );
  const prepared = summary.filter(
    (s) => s.planUploaded && s.syllabusReady && s.reportsReady,
  );
  const published = summary.filter((s) => s.reportPublished).length;
  const checked = prepared.filter((s) => s.checksReady).length;
  const rate = (n: number) =>
    majors.length ? ((100 * n) / majors.length).toFixed(1) + "%" : "—";
  const stats = [
    ["应评专业", majors.length, "已建批次 " + summary.length + " 个"],
    ["材料齐全", prepared.length, "方案、大纲及报告齐备"],
    ["已完成核对", checked, "占应评专业 " + rate(checked)],
    ["已发布", published, "含已归档，占应评专业 " + rate(published)],
  ];
  const visibleMajors = majors.filter(
    (m) => !status || (m.activeCycle?.phase ?? "未建批次") === status,
  );
  return (
    <>
      {college && (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {stats.map(([label, value, detail]) => (
            <div
              key={label}
              className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500 shadow-xs"
            >
              {label}
              <p className="my-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                {value}
              </p>
              {detail}
            </div>
          ))}
        </div>
      )}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-bold text-slate-900">
              {college ? "各专业评价进度" : "全校专业评价进度台账"}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              大纲和报告按课程统计，核对进度按有效支撑关系统计。
            </p>
          </div>
          <select
            value={status}
            aria-label="按审核状态筛选专业"
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700"
          >
            <option value="">全部状态</option>
            {[
              "采集中",
              "院级审核",
              "已退回",
              "已发布",
              "已归档",
              "历史补录",
              "未建批次",
            ].map((x) => (
              <option key={x} value={x}>
                {x === "院级审核" ? "待院级审核" : x}
              </option>
            ))}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[52rem] text-left text-xs">
            <thead className="border-y border-slate-200 bg-slate-50 text-[11.5px] text-slate-500">
              <tr>
                <th className="px-3 py-2.5 font-semibold">所属学院 / 专业</th>
                <th className="px-3 py-2.5 font-semibold">专业管理员</th>
                {[
                  "01 培养方案",
                  "02 教学大纲",
                  "03 课程报告",
                  "04 OBJ 核对",
                  "05 审核发布",
                ].map((t) => (
                  <th
                    key={t}
                    className="px-3 py-2.5 font-semibold whitespace-nowrap"
                  >
                    {t}
                  </th>
                ))}
                <th className="px-3 py-2.5 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!visibleMajors.length && (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-slate-500">
                    {!majors.length ? "本院暂无专业" : "没有符合此状态的专业"}
                  </td>
                </tr>
              )}
              {visibleMajors.map((major) => {
                const c = major.activeCycle;
                const steps = c?.steps;
                return (
                  <tr
                    key={major.id}
                    className="transition hover:bg-slate-50/70"
                  >
                    <td className="px-3 py-3">
                      <p className="font-bold text-slate-900">
                        {major.collegeName} · {major.name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {c
                          ? c.name + " · " + major.version
                          : (selectedCycleName || "") + " 未建批次"}
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      {major.managers.length > 0 ? (
                        <span className="font-medium text-slate-700">
                          {major.managers.map((m) => m.name).join("、")}
                        </span>
                      ) : (
                        <span className="font-semibold text-rose-600">
                          管理员空缺
                        </span>
                      )}
                    </td>
                    {c && steps ? (
                      <>
                        <td className="px-3 py-3">
                          {steps.planUploaded ? (
                            <span className="font-semibold text-emerald-700">
                              已上传
                            </span>
                          ) : (
                            "待上传"
                          )}
                          {steps.planUploaded && (
                            <div className="text-slate-500">
                              {major.requirementCount} 项要求 ·{" "}
                              {major.pointCount} 个指标点
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 tabular-nums">
                          {steps.planUploaded ? (
                            <Progress
                              count={steps.syllabusCount}
                              total={steps.totalCourses}
                            />
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-3 py-3 tabular-nums">
                          {steps.planUploaded ? (
                            <Progress
                              count={steps.reportCount}
                              total={steps.totalCourses}
                            />
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-3 py-3 tabular-nums">
                          {steps.planUploaded ? (
                            <Progress
                              count={steps.validMappingCount}
                              total={steps.supportCount}
                            />
                          ) : (
                            "—"
                          )}
                          <div className="text-xs text-rose-700">
                            {major.blockingAnomalyCount > 0 &&
                              major.blockingAnomalyCount + " 项阻断"}
                          </div>
                        </td>
                        <td className="px-3 py-3 font-medium text-slate-700">
                          <span
                            className={
                              steps.reportPublished
                                ? "rounded-md bg-emerald-50 px-2 py-1 text-emerald-800"
                                : "text-slate-700"
                            }
                          >
                            {c.reviewProgress ?? steps.reviewStage}
                          </span>
                          {c.minimumAttainment != null && (
                            <div
                              className={
                                c.minimumAttainment < major.threshold
                                  ? "text-amber-700"
                                  : "text-emerald-700"
                              }
                            >
                              最低 {c.minimumAttainment.toFixed(4)}
                              {c.minimumAttainment < major.threshold &&
                                " · 需改进"}
                            </div>
                          )}
                        </td>
                      </>
                    ) : (
                      <td colSpan={5} className="px-3 py-3 text-slate-500">
                        未建批次，暂无评价进度
                      </td>
                    )}
                    <td className="px-3 py-3 text-right">
                      {!c ? (
                        <details className="text-sky-700">
                          <summary className="cursor-pointer">查看原因</summary>
                          <p className="mt-1 max-w-44 text-left text-slate-600">
                            {selectedCycleName}
                            未建立评价批次，请联系专业管理员创建。其他年级数据未计入。
                          </p>
                        </details>
                      ) : (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <Link
                            className="text-sky-800 hover:underline"
                            href={
                              "/admin/accreditation/approval?" +
                              new URLSearchParams({
                                workspaceId: major.id,
                                cycleId: c.id,
                                step: "5",
                              })
                            }
                          >
                            五步核查
                          </Link>
                          <button
                            type="button"
                            onClick={() => openMajorDrill(major)}
                            className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 font-semibold text-sky-800 transition hover:bg-sky-100 disabled:opacity-40"
                          >
                            穿透查看
                            <ArrowRight aria-hidden="true" className="size-3" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
