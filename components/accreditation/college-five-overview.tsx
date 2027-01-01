"use client";
import { sameBatchCandidates } from "@/services/accreditation/evaluation-cycles";
import type { readAccreditation } from "@/services/accreditation/service";
import type { FiveStepSummary } from "@/services/accreditation/five-step-summary";

export const stepLabels = [
  "培养方案",
  "教学大纲",
  "课程质量报告",
  "评价数据核对",
  "达成度报告",
];

export function reviewSteps(s: FiveStepSummary, points: number) {
  return [
    {
      label: s.planUploaded ? points + " 个指标点" : "待上传",
      ok: s.planReady,
    },
    {
      label: s.syllabusCount + " / " + s.totalCourses + " 门",
      ok: s.syllabusReady,
    },
    {
      label: s.reportCount + " / " + s.totalCourses + " 门",
      ok: s.reportsReady,
    },
    {
      label: s.validMappingCount + " / " + s.supportCount + " 条",
      ok: s.checksReady,
    },
    { label: s.reviewStage, ok: s.reportPublished },
  ];
}

export function CollegeFiveOverview({
  data,
  collegeId,
  cycleName,
  onOpen,
}: {
  data: Awaited<ReturnType<typeof readAccreditation>>;
  collegeId?: string;
  cycleName: string;
  onOpen: (workspaceId: string, cycleId: string, step: number) => void;
}) {
  const programs = data.workspaces
    .filter((w) => w.collegeId === collegeId)
    .map((w) => {
      const matches = sameBatchCandidates(data.summaries, w.id, cycleName);
      return {
        w,
        r: matches.length === 1 ? matches[0] : undefined,
        ambiguous: matches.length > 1,
      };
    });
  const ready = programs.filter((p) => p.r?.steps?.reportPublished).length;
  return (
    <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-xs">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-900">
          {cycleName} · 各专业五步进度
        </h2>
        <span>
          已发布或归档 {ready} / {programs.length} 个专业
        </span>
      </div>
      {!programs.length ? (
        <p>当前学院暂无专业。</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[45rem] text-left tabular-nums">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="p-2">专业</th>
                {stepLabels.map((l, i) => (
                  <th key={l} className="p-2">
                    0{i + 1} {l}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {programs.map(({ w, r, ambiguous }) => (
                <tr key={w.id} className="border-t border-slate-100">
                  <th scope="row" className="p-2 text-slate-800">
                    {w.name}
                  </th>
                  {r?.steps ? (
                    reviewSteps(r.steps, r.pointCount).map(
                      ({ label, ok }, i) => (
                        <td key={i} className="p-1">
                          <button
                            type="button"
                            aria-label={[w.name, stepLabels[i], label].join(
                              " ",
                            )}
                            className={
                              "w-full rounded-lg px-2 py-2 text-left font-medium hover:underline " +
                              (ok
                                ? "bg-emerald-50 text-emerald-800"
                                : i === 4 && r.phase === "院级审核"
                                  ? "bg-sky-50 text-sky-800"
                                  : "bg-amber-50 text-amber-800")
                            }
                            onClick={() => onOpen(w.id, r.cycleId, i + 1)}
                          >
                            {label}
                            {i < 4 && !ok && (
                              <span className="block text-[11px]">待完善</span>
                            )}
                          </button>
                        </td>
                      ),
                    )
                  ) : (
                    <td className="p-3 text-slate-500" colSpan={5}>
                      {ambiguous
                        ? "同名批次，请从评价档案进入"
                        : r
                          ? "暂无步骤明细"
                          : "未建批次"}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
