"use client";

import {
  newestFirst,
  sameBatchCandidates,
} from "@/services/accreditation/evaluation-cycles";
import type { readAccreditation } from "@/services/accreditation/service";
import { stepLabels } from "./college-five-overview";

type Data = Awaited<ReturnType<typeof readAccreditation>>;
export type ReviewTarget = { id: string; name: string; cycleId?: string };
export function ReviewBatchSelect({
  data,
  target,
  busy,
  onSelect,
  missing,
}: {
  data: Data;
  target: ReviewTarget;
  busy: boolean;
  missing: boolean;
  onSelect: (target: ReviewTarget) => void;
}) {
  const choices = data.workspaces.filter((w) =>
    data.colleges.some((c) => c.id === w.collegeId),
  );
  const college = choices.find((w) => w.id === target.id)?.collegeId;
  const members = new Set(
    choices.filter((w) => w.collegeId === college).map((w) => w.id),
  );
  const here = data.summaries.filter((s) => s.id === target.id);
  const selected = here.find((s) => s.cycleId === target.cycleId);
  const names = new Set(
    data.summaries.filter((s) => members.has(s.id)).map((s) => s.name),
  );
  if (missing) names.add(target.name);
  const batches: ReviewTarget[] = [
    ...here,
    ...Array.from(names)
      .filter((name) => !sameBatchCandidates(here, target.id, name).length)
      .map((name) => ({ id: target.id, name })),
  ].sort(newestFirst);
  const control =
    "min-w-0 max-w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 focus-visible:outline-sky-600";
  const duplicate = (name: string) =>
    here.filter((s) => s.name === name).length > 1;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-600">
        <label className="flex max-w-full min-w-0 items-center gap-2 whitespace-nowrap">
          当前专业
          <select
            className={control}
            aria-label="当前专业"
            value={target.id}
            disabled={busy}
            onChange={(e) =>
              onSelect({ id: e.target.value, name: target.name })
            }
          >
            {choices.map((w) => (
              <option key={w.id} value={w.id}>
                {w.collegeName} / {w.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex max-w-full min-w-0 items-center gap-2 whitespace-nowrap">
          评价批次
          <select
            className={control}
            aria-label="评价批次"
            value={target.cycleId ?? "missing:" + target.name}
            disabled={busy}
            onChange={(e) => {
              const batch = batches.find(
                (b) => (b.cycleId ?? "missing:" + b.name) === e.target.value,
              );
              if (batch) onSelect(batch);
            }}
          >
            {!target.cycleId && duplicate(target.name) && (
              <option disabled value={"missing:" + target.name}>
                请选择同名批次
              </option>
            )}
            {batches.map((b) => {
              const key = b.cycleId ?? "missing:" + b.name;
              const row = here.find((s) => s.cycleId === b.cycleId);
              return (
                <option key={key} value={key}>
                  {b.name}
                  {!b.cycleId
                    ? " · 未建批次"
                    : duplicate(b.name)
                      ? " · " +
                        row?.version +
                        " · " +
                        row?.phase +
                        " · " +
                        b.cycleId.slice(-5)
                      : ""}
                </option>
              );
            })}
          </select>
        </label>
        {selected && (
          <span className="text-slate-600">
            {selected.version}培养方案 ·{" "}
            {selected.reviewVersion
              ? "报告 V" + selected.reviewVersion + " · "
              : ""}
            {selected.steps.reviewStage}
          </span>
        )}
        {data.user.role === "ADMIN" && (
          <span className="ml-auto rounded-full bg-sky-50 px-3 py-1 font-medium text-sky-800">
            校级只读
          </span>
        )}
      </div>
      {missing && (
        <section
          role="status"
          className="rounded-xl border bg-white p-5 text-sm text-slate-600"
        >
          <p className="mb-4 font-semibold text-slate-800">
            {choices.find((w) => w.id === target.id)?.name} · {target.name}{" "}
            {duplicate(target.name)
              ? "存在多个同名批次，请选择具体批次。"
              : "未建批次，请切换专业或评价批次。"}
          </p>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
            {stepLabels.map((label, i) => (
              <button
                disabled
                key={label}
                className="rounded-xl border bg-slate-50 p-3 text-left text-xs text-slate-500"
              >
                0{i + 1}　{label}
                <span className="mt-2 block">暂无数据</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
