"use client";
import { EvaluationBadge } from "@/components/accreditation/evaluation-status";

import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  Download,
  ShieldAlert,
  X,
} from "lucide-react";
import Link from "next/link";
import { createPortal } from "react-dom";
import React, { useEffect, useState } from "react";
import type {
  SchoolComplianceAnomaly,
  SchoolMajorOverview,
} from "@/services/accreditation/school-overview-types";

import { reportStageLabel } from "@/services/accreditation/evaluation-scope";

function resultLabel(major: SchoolMajorOverview) {
  const cycle = major.activeCycle;
  return !cycle
    ? "未建批次"
    : cycle.phase === "历史补录"
      ? "历史补录"
      : cycle.steps.reportPublished
        ? "正式结果"
        : cycle.phase === "院级审核"
          ? "送审稿 · 非正式"
          : "试算 · 非正式";
}
function downloadMajorCsv(major: SchoolMajorOverview) {
  const c = major.activeCycle;
  if (!c) return;
  const rows: Array<Array<string | number>> = [
    ["学院", major.collegeName, "专业", major.name],
    ["评价批次", major.activeCycle?.name ?? "", "结果口径", resultLabel(major)],
    [
      "达成度报告状态",
      reportStageLabel(c.steps.reviewStage, c.reviewProgress),
      "报告版本",
      major.activeCycle?.reportVersion
        ? "V" + major.activeCycle.reportVersion
        : "—",
    ],
    ["培养方案版本", major.version],
  ];
  if (c.phase === "历史补录") {
    rows.push(["仅保留历史汇总"], [], ["毕业要求", "名称", "达成度"]);
    for (const req of major.requirements)
      rows.push(["GR" + req.id, req.name, req.value?.toFixed(4) ?? ""]);
  } else {
    rows.push(
      ["达标阈值", major.threshold],
      ["已收齐课程", c.receivedCourses, "支撑课程总数", c.totalCourses],
      [
        "待补齐课程",
        c.totalCourses - c.receivedCourses,
        "需补正课程",
        c.returnedCourses,
      ],
      [
        "平台直连",
        c.directCourses ?? 0,
        "报告或手工录入",
        c.manualOrReportCourses ?? 0,
        "跨院协作",
        c.collaborationCourses ?? 0,
      ],
      [],
      [
        "指标点",
        "支撑课程",
        "支撑等级",
        "方案权重(W)",
        "OBJ编号",
        "OBJ分配(α)",
        "有效权重(β)",
        "目标达成度(A)",
        "映射状态",
      ],
    );
  }
  for (const pt of c.phase === "历史补录" ? [] : major.points) {
    for (const sup of pt.supports) {
      if (sup.goals.length === 0) {
        rows.push([
          pt.id,
          sup.course,
          sup.level ?? "",
          sup.weight.toFixed(4),
          "未细分OBJ",
          "",
          "",
          "",
          "待核定OBJ映射",
        ]);
      } else {
        for (const g of sup.goals) {
          rows.push([
            pt.id,
            sup.course,
            sup.level ?? "",
            sup.weight.toFixed(4),
            g.id,
            g.weight.toFixed(4),
            (sup.weight * g.weight).toFixed(4),
            g.score != null ? g.score.toFixed(4) : "",
            sup.validMapping ? "已核定" : "映射无效，待核对",
          ]);
        }
      }
    }
  }
  const csv = rows
    .map((r) =>
      r
        .map((cell) => {
          const text = String(cell ?? "");
          const safe = /^\s*[=+@-]/.test(text) ? `'${text}` : text;
          return `"${safe.replaceAll('"', '""')}"`;
        })
        .join(","),
    )
    .join("\r\n");
  const url = URL.createObjectURL(
    new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${major.name}-${major.activeCycle?.name ?? major.version}-校级追溯明细.csv`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function MajorDrilldownDrawer({
  major,
  anomalies,
  origin,
  focusPointId,
  onClose,
}: {
  major: SchoolMajorOverview | null;
  anomalies: SchoolComplianceAnomaly[];
  origin?: {
    from: "cockpit" | "compliance" | "organization";
    scopeBatch?: string;
    scopeCollege?: string;
  };
  focusPointId?: string;
  onClose: () => void;
}) {
  const [expandedPointId, setExpandedPointId] = useState<string>("");

  useEffect(() => {
    if (!major) return;
    if (focusPointId && major.points.some((p) => p.id === focusPointId)) {
      setExpandedPointId(focusPointId);
    } else {
      const firstIssue = major.points.find((p) => p.issues.length > 0);
      setExpandedPointId(firstIssue?.id ?? major.points[0]?.id ?? "");
    }
  }, [major, focusPointId]);

  useEffect(() => {
    if (!major) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [major, onClose]);

  if (!major || typeof document === "undefined") return null;
  const historical = major.activeCycle?.phase === "历史补录";
  const trial =
    major.activeCycle &&
    !major.activeCycle.steps.reportPublished &&
    major.activeCycle.phase !== "历史补录";
  const complete =
    major.requirements.length === major.requirementCount &&
    major.requirementCount > 0 &&
    major.requirements.every((req) => req.value != null);
  const minimum =
    (trial || historical) && complete
      ? Math.min(...major.requirements.map((req) => Number(req.value)))
      : major.activeCycle?.minimumAttainment;

  const majorAnomalies = anomalies.filter((a) => a.workspaceId === major.id);
  const approvalHref =
    "/admin/accreditation/approval?" +
    new URLSearchParams({
      workspaceId: major.id,
      ...(major.activeCycle ? { cycleId: major.activeCycle.id } : {}),
      ...origin,
    });

  return createPortal(
    <div
      className="ai-backdrop-fade fixed inset-0 z-[80] flex justify-end bg-slate-900/30 backdrop-blur-[2px]"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${major.name} 校级只读穿透视图`}
        className="flex h-full w-full max-w-[640px] flex-col bg-white shadow-2xl"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200 bg-slate-50/70 px-6 py-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <EvaluationBadge status="只读">校级只读穿透</EvaluationBadge>
              <span className="text-xs font-medium text-slate-600">
                {major.collegeName}
                {major.activeCycle && " · " + major.activeCycle.name}
              </span>
              {major.activeCycle && (
                <EvaluationBadge
                  status={reportStageLabel(
                    major.activeCycle.steps.reviewStage,
                    major.activeCycle.reviewProgress,
                  )}
                />
              )}
            </div>
            <h2 className="mt-2 text-lg font-bold text-slate-900">
              {major.name} ·{" "}
              {historical ? "历史毕业要求汇总" : "毕业要求与 OBJ 追溯"}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {major.version} · {major.requirementCount} 条毕业要求 ·{" "}
              {historical ? (
                "仅保留历史汇总"
              ) : (
                <>
                  {major.pointCount} 个指标点 · 达标线 {major.threshold}
                  （取所属指标点最小值）
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭穿透抽屉"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 [scrollbar-width:thin] [scrollbar-color:#cbd5e1_transparent] space-y-6 overflow-y-auto px-6 py-5">
          {major.activeCycle && !historical && (
            <section className="space-y-2 rounded-xl bg-sky-50 p-3 text-xs text-sky-900">
              <div className="flex flex-wrap justify-between gap-2">
                <b>
                  <EvaluationBadge status={resultLabel(major)} />
                  {major.activeCycle.reportVersion
                    ? " · V" + major.activeCycle.reportVersion
                    : ""}
                </b>
                <Link
                  prefetch={false}
                  href={approvalHref + "&review=history"}
                  className="underline"
                >
                  查看本批次审核记录
                </Link>
              </div>
              <div className="flex flex-wrap gap-2">
                {[
                  "方案 " +
                    (major.activeCycle.steps.planUploaded
                      ? "已上传"
                      : "待上传"),
                  "大纲 " +
                    major.activeCycle.steps.syllabusCount +
                    "/" +
                    major.courseCount,
                  "课程数据 " +
                    major.activeCycle.steps.reportCount +
                    "/" +
                    major.courseCount,
                  "映射 " +
                    major.activeCycle.steps.validMappingCount +
                    "/" +
                    major.supportCount,
                  "达成度报告",
                ].map((name, i) => (
                  <Link
                    key={i}
                    className="rounded border border-sky-200 bg-white px-2 py-1 hover:bg-sky-100"
                    href={approvalHref + "&step=" + (i + 1)}
                  >
                    0{i + 1} {name}
                  </Link>
                ))}
              </div>
            </section>
          )}
          {/* 本专业异常提醒 */}
          {majorAnomalies.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <ShieldAlert
                  aria-hidden="true"
                  className="size-4 text-rose-600"
                />
                需关注异常与治理项（{majorAnomalies.length}）
              </h3>
              <div className="space-y-2">
                {majorAnomalies.map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                      item.severity === "BLOCKING"
                        ? "border-rose-200 bg-rose-50/70 text-rose-900"
                        : "border-amber-200 bg-amber-50/70 text-amber-900"
                    }`}
                  >
                    <p className="font-bold">{item.title}</p>
                    <p className="mt-0.5 leading-5 opacity-90">{item.detail}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 毕业要求达成度概览 */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                毕业要求达成度（{major.requirements.length} 项）
              </h3>
              <span className="text-xs text-slate-500">
                {trial ? "试算最低达成度" : "最低达成度"}
                <strong className="ml-1 text-slate-900 tabular-nums">
                  {minimum != null ? minimum.toFixed(4) : "待完成"}
                </strong>
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {major.requirements.map((req) => {
                const below =
                  !historical &&
                  req.value !== null &&
                  req.value < major.threshold;
                const pct =
                  req.value !== null
                    ? Math.min(100, Math.round(req.value * 100))
                    : 0;
                return (
                  <div
                    key={req.id}
                    className={`rounded-xl border p-3 ${
                      below
                        ? "border-rose-200 bg-rose-50/50"
                        : "border-slate-200/80 bg-slate-50/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-semibold text-slate-800">
                        GR{req.id} · {req.name}
                      </span>
                      <span
                        className={`shrink-0 font-bold tabular-nums ${
                          req.value === null
                            ? "text-slate-400"
                            : historical
                              ? "text-slate-700"
                              : below
                                ? "text-rose-700"
                                : "text-emerald-700"
                        }`}
                      >
                        {req.value !== null ? req.value.toFixed(4) : "待完成"}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                      <div
                        className={`h-full rounded-full ${
                          below ? "bg-rose-500" : "bg-sky-600"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 指标点与 OBJ 有效权重钻取 */}
          {!historical && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  指标点 × 课程支撑 × OBJ 有效权重明细（{major.points.length}{" "}
                  项）
                </h3>
                <span className="text-[11.5px] text-slate-500">
                  有效权重 β = W × α
                </span>
              </div>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                {major.points.map((pt) => {
                  const isOpen = expandedPointId === pt.id;
                  const weightBad = Math.abs(pt.sum - 1) > 0.0005;
                  return (
                    <div key={pt.id}>
                      <button
                        type="button"
                        onClick={() => setExpandedPointId(isOpen ? "" : pt.id)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs transition hover:bg-slate-50"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 font-mono font-bold text-slate-700">
                            {pt.id}
                          </span>
                          <span className="truncate font-medium text-slate-800">
                            {pt.description}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {weightBad && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                              <AlertTriangle
                                aria-hidden="true"
                                className="size-3"
                              />
                              权重 {Math.round(pt.sum * 100)}%
                            </span>
                          )}
                          <span className="font-semibold text-slate-600 tabular-nums">
                            {pt.value !== null ? pt.value.toFixed(4) : "待完成"}
                          </span>
                          <ChevronDown
                            aria-hidden="true"
                            className={`size-4 text-slate-400 transition-transform ${
                              isOpen ? "rotate-180" : ""
                            }`}
                          />
                        </div>
                      </button>
                      {isOpen && (
                        <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3">
                          <p className="text-xs leading-5 text-slate-600">
                            {pt.description}
                            {pt.page ? (
                              <span className="ml-1.5 text-slate-400">
                                （来源 PDF 第 {pt.page} 页）
                              </span>
                            ) : null}
                          </p>
                          <div className="mt-2.5 overflow-x-auto rounded-lg border border-slate-200 bg-white">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-slate-50 text-[11px] text-slate-500">
                                <tr>
                                  <th className="px-3 py-2 font-semibold">
                                    支撑课程
                                  </th>
                                  <th className="px-2 py-2 font-semibold">
                                    等级
                                  </th>
                                  <th className="px-2 py-2 font-semibold">
                                    PDF 权重 W
                                  </th>
                                  <th className="px-2 py-2 font-semibold">
                                    OBJ 分配 α
                                  </th>
                                  <th className="px-2 py-2 text-right font-semibold">
                                    达成度
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {pt.supports.map((sup) => (
                                  <tr key={`${pt.id}-${sup.course}`}>
                                    <td className="px-3 py-2 font-medium text-slate-800">
                                      {sup.course}
                                    </td>
                                    <td className="px-2 py-2">
                                      <span
                                        className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                          sup.level === "待核对"
                                            ? "bg-amber-100 text-amber-800"
                                            : "bg-slate-100 text-slate-600"
                                        }`}
                                      >
                                        {sup.level ?? "—"}
                                      </span>
                                    </td>
                                    <td className="px-2 py-2 tabular-nums">
                                      {Math.round(sup.weight * 100)}%
                                    </td>
                                    <td className="px-2 py-2 text-slate-600">
                                      {!sup.validMapping && (
                                        <span className="text-amber-800">
                                          待核对 ·{" "}
                                        </span>
                                      )}
                                      {sup.goals.length > 0
                                        ? sup.goals
                                            .map(
                                              (g) =>
                                                `${g.id}(${Math.round(g.weight * 100)}% → β=${Math.round(sup.weight * g.weight * 100)}%)`,
                                            )
                                            .join("、")
                                        : "尚未细分 OBJ"}
                                    </td>
                                    <td className="px-2 py-2 text-right font-semibold tabular-nums">
                                      {sup.value !== null
                                        ? sup.value.toFixed(4)
                                        : "—"}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-6 py-3.5">
          <button
            type="button"
            disabled={!major.activeCycle}
            onClick={() => downloadMajorCsv(major)}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
          >
            <Download aria-hidden="true" className="size-3.5" />
            导出穿透追溯 CSV
          </button>
          <Link
            href={approvalHref}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-700 px-4 text-xs font-semibold text-white transition hover:bg-sky-800"
          >
            五步穿透核查
            <ArrowUpRight aria-hidden="true" className="size-3.5" />
          </Link>
        </footer>
      </aside>
    </div>,
    document.body,
  );
}
