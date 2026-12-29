"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Check, Info, Upload } from "lucide-react";
import { adminConfirm } from "@/components/ui/admin-dialog";
import type { Report } from "@/services/accreditation/calculation.mjs";
import type { Plan } from "@/services/accreditation/schemas";
import {
  compareRequirements,
  referenceTolerance,
} from "@/services/accreditation/reference-report";

type Original = {
  requirements: string[];
  referenceReport: NonNullable<Plan["referenceReport"]>;
};
export type RestoreReference = (
  data: Original,
  fileName: string,
) => Promise<boolean>;

function RestoreOriginal({
  busy,
  onRestore,
}: {
  busy: boolean;
  onRestore: RestoreReference;
}) {
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  async function read(file: File) {
    setError("");
    setReading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("referenceOnly", "true");
      const response = await fetch("/api/accreditation/ai/parse-plan", {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(60000),
      });
      const result: { data?: Original; error?: string } = await response.json();
      if (!response.ok || !result.data)
        throw Error(result.error || "原表读取失败，请重试。");
      if (
        await adminConfirm({
          title: "确认补录当前届次的原表 6？",
          message:
            "已从《" +
            file.name +
            "》读取 " +
            result.data.referenceReport.length +
            " 项原值。请核对文件所属届次。补录只保存原值，现有成绩、权重和审批状态保持不变。",
          confirmLabel: "保存原值",
        })
      ) {
        if (!(await onRestore(result.data, file.name)))
          setError("未保存，请检查页面提示后重试。");
      }
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "读取失败，请重新选择原申请书。",
      );
    } finally {
      setReading(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-600">
      <span>
        当前届次尚无原表 6。可从原申请书 DOCX 补录对照值，保留现有成绩和权重。
      </span>
      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-sky-800 focus-within:ring-2 focus-within:ring-sky-600">
        <Upload aria-hidden className="size-4" />
        {reading ? "正在读取…" : "补录原表 6"}
        <input
          type="file"
          className="sr-only"
          accept=".docx"
          disabled={busy || reading}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void read(file);
          }}
        />
      </label>
      {error && (
        <p role="alert" className="w-full text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function formatValue(value: number | null | undefined, original: boolean) {
  if (value == null) return original ? "待补录" : "待出分";
  if (!original) return value.toFixed(4);
  return Number(value.toFixed(3)) === value ? value.toFixed(3) : String(value);
}

function ValueRow({
  original = false,
  value,
  below = false,
}: {
  original?: boolean;
  value?: number | null;
  below?: boolean;
}) {
  return (
    <div className="flex items-center gap-3 text-xs text-slate-600">
      <span className="w-14 shrink-0">{original ? "原表 6" : "系统重算"}</span>
      <div
        aria-hidden
        className="h-2 grow overflow-hidden rounded-full bg-slate-100"
      >
        {value != null && (
          <div
            className={
              "h-full rounded-full motion-safe:transition-[width] " +
              (original
                ? "bg-slate-400"
                : below
                  ? "bg-orange-500"
                  : "bg-sky-600")
            }
            style={{ width: Math.min(100, value * 100) + "%" }}
          />
        )}
      </div>
      <strong
        title={original && value != null ? String(value) : undefined}
        className={
          "min-w-16 text-right tabular-nums " +
          (original || value == null
            ? "text-slate-600"
            : below
              ? "text-orange-700"
              : "text-sky-700")
        }
      >
        {formatValue(value, original)}
        {below && <span className="sr-only">低于达标线</span>}
      </strong>
    </div>
  );
}

function Difference({
  status,
  difference,
}: ReturnType<typeof compareRequirements>[number]) {
  const badge =
    "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold tabular-nums ";
  if (status === "matched")
    return (
      <span className={badge + "bg-emerald-50 text-emerald-800"}>
        <Check aria-hidden className="size-3.5" />
        吻合
      </span>
    );
  if (difference === null)
    return (
      <span className={badge + "bg-slate-100 text-slate-600"}>
        {status === "missing" ? "原表待补录" : "待出分"}
      </span>
    );
  const Icon = difference > 0 ? ArrowUp : ArrowDown;
  return (
    <span className={badge + "bg-amber-50 text-amber-800"}>
      <Icon aria-hidden className="size-3.5" />
      {difference > 0 ? "系统高" : "系统低"} {Math.abs(difference).toFixed(4)}
    </span>
  );
}

export function RequirementComparison({
  report,
  referenceReport,
  threshold,
  missingCourses,
  busy,
  onRefresh,
  onRestore,
  onFillCourse,
}: {
  report: Report;
  referenceReport: Plan["referenceReport"];
  threshold: number;
  missingCourses: { name: string }[];
  busy: boolean;
  onRefresh?: (signal: AbortSignal) => Promise<void>;
  onRestore?: RestoreReference;
  onFillCourse: (name: string) => void;
}) {
  const [onlyDifferences, setOnlyDifferences] = useState(false);
  const [byDifference, setByDifference] = useState(false);
  // 同页保存后工作区立即重载。仅在步骤 4 可见时检查其他页面或教师的更新。
  useEffect(() => {
    if (busy || !onRefresh) return;
    const controller = new AbortController();
    let running = false;
    const refresh = async () => {
      if (running || document.hidden) return;
      running = true;
      try {
        await onRefresh(controller.signal);
      } finally {
        running = false;
      }
    };
    const timer = window.setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [busy, onRefresh]);

  const rows = compareRequirements(report.requirements, referenceReport);
  const compare = Boolean(referenceReport?.length);
  const different = rows.filter((row) => row.status === "different");
  const matched = rows.filter((row) => row.status === "matched").length;
  const waiting = rows.length - matched - different.length;
  const visible = compare && onlyDifferences ? different : rows;
  if (compare && byDifference)
    visible.sort(
      (a, b) =>
        (b.difference == null ? -1 : Math.abs(b.difference)) -
        (a.difference == null ? -1 : Math.abs(a.difference)),
    );
  const missing = new Set(missingCourses.map((course) => course.name));
  return (
    <>
      {!compare && onRestore && (
        <RestoreOriginal busy={busy} onRestore={onRestore} />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700">
        <div aria-live="polite" className="flex flex-wrap items-center gap-3">
          <h3 className="border-r border-slate-200 pr-3 text-sm font-bold text-slate-900">
            原文档表 6 核对
          </h3>
          <span>共 {rows.length} 项</span>
          <strong className="text-emerald-700">{matched} 项吻合</strong>
          <strong className="text-amber-800">
            {different.length} 项有偏差
          </strong>
          {waiting > 0 && <span>{waiting} 项{compare?"待核对":"原表待补录"}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex cursor-pointer items-center gap-2 font-semibold">
            <input
              type="checkbox"
              disabled={!compare}
              className="size-4 accent-sky-700"
              checked={onlyDifferences}
              onChange={(e) => setOnlyDifferences(e.target.checked)}
            />
            只看有偏差的项
          </label>
          <select
            aria-label="对比排序"
            disabled={!compare}
            className="rounded-lg border border-slate-300 bg-white px-2 py-2"
            value={byDifference ? "difference" : "id"}
            onChange={(e) => setByDifference(e.target.value === "difference")}
          >
            <option value="id">按编号排序</option>
            <option value="difference">偏差从大到小</option>
          </select>
        </div>
      </div>
      {visible.length === 0 && (
        <p role="status" className="py-6 text-center text-sm text-slate-600">
          当前没有符合筛选条件的毕业要求。
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((row) => {
          const { req, original } = row;
          const points = report.points.filter(
            (p) => Number(p.id.split("-")[0]) === req.id,
          );
          const absent = Array.from(
            new Set(
              points.flatMap((p) =>
                p.details
                  .filter((d) => d.value === null && missing.has(d.course))
                  .map((d) => d.course),
              ),
            ),
          );
          const below = req.value !== null && req.value < threshold;
          return (
            <article
              key={req.id}
              className={
                "space-y-2 rounded-xl border p-3.5 " +
                (req.value === null
                  ? "border-dashed border-slate-300 bg-slate-50"
                  : below
                    ? "border-orange-300 bg-orange-50/50"
                    : "border-slate-200 bg-white")
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900">
                  <span className="mr-2 text-xs text-slate-500">
                    GR{req.id}
                  </span>
                  {req.name.split(/[：:]/)[0]}
                </h4>
                <Difference {...row} />
              </div>
              <ValueRow value={req.value} below={below} />
              <ValueRow original value={original} />
              {below && (
                <p className="text-xs font-semibold text-orange-800">
                  低于达标线 {threshold.toFixed(2)}
                </p>
              )}
              {req.value === null &&
                (absent.length ? (
                  <button
                    type="button"
                    onClick={() => onFillCourse(absent[0])}
                    className="text-left text-xs font-semibold text-amber-800 underline underline-offset-2"
                    title={absent.join("、")}
                  >
                    缺《{absent[0]}》
                    {absent.length > 1 ? "等 " + absent.length + " 门" : ""} →
                    点此补录
                  </button>
                ) : (
                  <p className="text-xs text-amber-800">
                    {points.flatMap((p) => p.issues)[0] ??
                      "请核对该毕业要求关联的观测点"}
                  </p>
                ))}
            </article>
          );
        })}
      </div>
      {compare && (
        <p className="flex items-center gap-2 text-xs text-slate-600">
          <Info aria-hidden className="size-4 shrink-0" />
          偏差为系统重算值减去原表值，绝对值不超过 {referenceTolerance}{" "}
          视为吻合。偏差标签与是否达标分别判断。
        </p>
      )}
    </>
  );
}
