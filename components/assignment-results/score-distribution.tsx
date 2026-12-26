import type { DistributionBucket } from "@/services/assignment-results/types";

interface ScoreDistributionProps {
  buckets: DistributionBucket[];
}

interface BucketStyle {
  tierLabel: string;
  barClass: string;
  dotClass: string;
  order: number;
}

function bucketMeta(bucket: DistributionBucket): BucketStyle {
  const text = `${bucket.key} ${bucket.label}`;
  if (/90/u.test(text)) {
    return {
      tierLabel: "优秀",
      barClass: "bg-emerald-600",
      dotClass: "bg-emerald-600",
      order: 0,
    };
  }
  if (/80/u.test(text)) {
    return {
      tierLabel: "良好",
      barClass: "bg-sky-700",
      dotClass: "bg-sky-700",
      order: 1,
    };
  }
  if (/70/u.test(text)) {
    return {
      tierLabel: "中等",
      barClass: "bg-sky-400",
      dotClass: "bg-sky-400",
      order: 2,
    };
  }
  if (/60/u.test(text)) {
    return {
      tierLabel: "及格",
      barClass: "bg-amber-500",
      dotClass: "bg-amber-500",
      order: 3,
    };
  }
  return {
    tierLabel: "待提升",
    barClass: "bg-rose-500",
    dotClass: "bg-rose-500",
    order: 4,
  };
}

export function ScoreDistribution({ buckets }: ScoreDistributionProps) {
  const total = buckets.reduce((sum, bucket) => sum + bucket.count, 0);
  const decorated = buckets
    .map((bucket) => ({
      bucket,
      meta: bucketMeta(bucket),
    }))
    .sort((a, b) => a.meta.order - b.meta.order);

  const maximum = Math.max(1, ...decorated.map((item) => item.bucket.count));

  const highCount = decorated
    .filter((item) => item.meta.order <= 1)
    .reduce((sum, item) => sum + item.bucket.count, 0);
  const midCount = decorated
    .filter((item) => item.meta.order === 2 || item.meta.order === 3)
    .reduce((sum, item) => sum + item.bucket.count, 0);
  const lowCount = decorated
    .filter((item) => item.meta.order >= 4)
    .reduce((sum, item) => sum + item.bucket.count, 0);

  const excellentCount = decorated
    .filter((item) => item.meta.order === 0)
    .reduce((sum, item) => sum + item.bucket.count, 0);
  const goodCount = highCount - excellentCount;
  const mediumCount = decorated
    .filter((item) => item.meta.order === 2)
    .reduce((sum, item) => sum + item.bucket.count, 0);
  const passOnlyCount = midCount - mediumCount;

  const pct = (count: number) =>
    total > 0 ? `${((count / total) * 100).toFixed(1)}%` : "0.0%";

  const diagnosis =
    total === 0
      ? ""
      : lowCount === 0
        ? `全班全员及格，其中 ${pct(highCount)} 达到良好及以上。`
        : highCount >= total * 0.4
          ? `高分段表现突出（${pct(excellentCount)} 优秀），${lowCount} 名 60 分以下学生建议重点跟进。`
          : lowCount >= total * 0.3
            ? `60 分以下占 ${pct(lowCount)}（${lowCount} 人），建议优先针对高频错题集中讲评。`
            : `成绩整体呈中间集中分布，${midCount} 人位于 60–79 分提优区间，${lowCount} 人待重点帮扶。`;

  return (
    <section className="bg-card flex flex-col gap-3.5 rounded-xl border border-slate-200 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold text-slate-900">学生成绩分布</h2>
        <span className="text-muted-foreground text-xs tabular-nums">
          已完成批改 {total} 人 · 按分数段由高到低
        </span>
      </div>
      {total === 0 ? (
        <div className="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">
          暂无最终成绩，完成批改后将生成成绩分布。
        </div>
      ) : (
        <>
          <figure className="space-y-2" aria-label="学生成绩分布柱状图">
            {decorated.map(({ bucket, meta }) => {
              const barWidth =
                bucket.count > 0
                  ? Math.max(5, (bucket.count / maximum) * 100)
                  : 0;
              return (
                <div
                  className="grid grid-cols-[6.75rem_minmax(0,1fr)_5.75rem] items-center gap-3 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                  key={bucket.key}
                >
                  <span className="flex items-center gap-1.5 font-semibold text-slate-700">
                    <span
                      aria-hidden="true"
                      className={`size-2 shrink-0 rounded-full ${meta.dotClass}`}
                    />
                    <span className="tabular-nums">{bucket.label}</span>
                    <span className="font-medium text-slate-500">
                      {meta.tierLabel}
                    </span>
                  </span>
                  <div className="h-2.5 overflow-hidden rounded-full bg-slate-200/75">
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ${meta.barClass}`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                  <span className="text-right text-slate-600 tabular-nums">
                    <strong className="font-semibold text-slate-900">
                      {bucket.count} 人
                    </strong>{" "}
                    · {pct(bucket.count)}
                  </span>
                </div>
              );
            })}
          </figure>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2">
              <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <span className="size-2 rounded-full bg-emerald-600" />
                高分段（≥80）
              </p>
              <p className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                {highCount} 人
                <span className="ml-1 text-[11px] font-medium text-slate-500">
                  {pct(highCount)}
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                优秀 {excellentCount} · 良好 {goodCount}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2">
              <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <span className="size-2 rounded-full bg-sky-400" />
                中间层（60–79）
              </p>
              <p className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                {midCount} 人
                <span className="ml-1 text-[11px] font-medium text-slate-500">
                  {pct(midCount)}
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                中等 {mediumCount} · 及格 {passOnlyCount}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2">
              <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <span className="size-2 rounded-full bg-rose-500" />
                待帮扶（&lt;60）
              </p>
              <p className="mt-0.5 text-sm font-bold text-rose-700 tabular-nums">
                {lowCount} 人
                <span className="ml-1 text-[11px] font-medium text-slate-500">
                  {pct(lowCount)}
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {lowCount > 0 ? "建议优先跟进辅导" : "全员达标"}
              </p>
            </div>
          </div>

          <div className="mt-auto space-y-2 border-t border-slate-100 pt-2.5">
            <div
              aria-label="全班各分数段占比构成"
              className="flex h-2 overflow-hidden rounded-full bg-slate-100"
              role="img"
            >
              {decorated.map(({ bucket, meta }) =>
                bucket.count > 0 ? (
                  <span
                    className={`h-full ${meta.barClass}`}
                    key={bucket.key}
                    style={{ width: `${(bucket.count / total) * 100}%` }}
                  />
                ) : null,
              )}
            </div>
            <p className="text-xs text-slate-500">{diagnosis}</p>
          </div>
        </>
      )}
    </section>
  );
}
