"use client";

import { formatAttainment } from "@/services/accreditation/helpers";

type Cohort = { name: string; threshold: number };
type ChartRow = {
  id: number;
  name: string;
  value: number | null;
  previous: number | null;
  hint?: string;
};

type ChartProps = {
  rows: ChartRow[];
  current: Cohort;
  baseline?: Cohort;
  selected: number | null;
  onSelect: (id: number) => void;
  onlyDirect: boolean;
  onOnlyDirectChange: (value: boolean) => void;
};

const plotHeight = 182;
const thresholdLabel = (value: number) =>
  Number(value.toFixed(2)) === value ? value.toFixed(2) : String(value);

function description(cohort: Cohort, value: number | null) {
  if (value === null) return cohort.name + " 待完成";
  return (
    cohort.name +
    " " +
    formatAttainment(value) +
    (value >= cohort.threshold ? " 达标" : " 未达标")
  );
}

function Bar({
  value,
  threshold,
  paired,
}: {
  value: number | null;
  threshold?: number;
  paired: boolean;
}) {
  if (value === null)
    return <span className="mb-1 text-[11px] text-slate-500">待完成</span>;
  const color =
    threshold === undefined
      ? "bg-slate-300 text-slate-600"
      : value >= threshold
        ? "bg-sky-700 text-slate-800"
        : "bg-orange-500 text-orange-800";
  return (
    <span
      className={`relative rounded-t transition-[height] motion-reduce:transition-none ${paired ? "w-4.5" : "w-7"} ${color}`}
      style={{ height: Math.max(2, value * plotHeight) }}
    >
      <span className="absolute bottom-full left-1/2 z-20 mb-0.5 -translate-x-1/2 rounded-xs bg-white/95 px-px text-[10.5px] leading-4 font-semibold tabular-nums">
        {formatAttainment(value, 3)}
      </span>
    </span>
  );
}

function PlotGuides({ current, other }: { current: number; other?: number }) {
  const labels = [current];
  if (other !== undefined && Math.abs(other - current) * plotHeight >= 14)
    labels.push(other);
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0"
      style={{ height: plotHeight }}
    >
      {[1, 0.8, 0.6, 0.4, 0.2]
        .filter((v) => v !== current && v !== other)
        .map((tick) => (
          <div
            key={tick}
            className="absolute inset-x-0 border-t border-dashed border-slate-200"
            style={{ bottom: tick * plotHeight }}
          >
            {labels.every((v) => Math.abs(v - tick) * plotHeight >= 15) && (
              <span className="absolute right-[calc(100%+6px)] -translate-y-1/2 text-[11px] text-slate-500">
                {thresholdLabel(tick)}
              </span>
            )}
          </div>
        ))}
      {[current, other].map((cut, index) =>
        cut === undefined ? null : (
          <div
            key={index}
            className={
              "absolute inset-x-0 z-10 border-dashed " +
              (index
                ? "border-t border-slate-500! text-slate-600"
                : "border-t-2 border-red-600! font-bold text-red-700")
            }
            style={{ bottom: cut * plotHeight }}
          >
            {labels.includes(cut) && (
              <span className="absolute right-[calc(100%+6px)] -translate-y-1/2 text-[11px]">
                {thresholdLabel(cut)}
              </span>
            )}
          </div>
        ),
      )}
    </div>
  );
}

export function RequirementComparisonChart({
  rows,
  current,
  baseline,
  selected,
  onSelect,
  onlyDirect,
  onOnlyDirectChange,
}: ChartProps) {
  const secondary =
    baseline?.threshold === current.threshold ? undefined : baseline?.threshold;
  const hasPairs = baseline && rows.some((row) => row.previous !== null);
  return (
    <section
      className="min-w-0 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-xs sm:p-5"
      aria-label={baseline ? "两届达成度对比" : "本届达成度"}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            {baseline
              ? `毕业要求达成度对比（${current.name}与${baseline.name}）`
              : current.name + "毕业要求达成度"}
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
            {baseline &&
              `差值 = ${current.name} − ${baseline.name}。${onlyDirect ? "仅显示可直接对比项。" : "同名或等义的毕业要求自动对应，两届分数并排显示。"}`}
            点击柱子定位到下方对应的毕业要求。
            <span className="sm:hidden">左右滑动查看更多。</span>
          </p>
        </div>
        {baseline && (
          <button
            type="button"
            role="switch"
            aria-checked={onlyDirect}
            onClick={() => onOnlyDirectChange(!onlyDirect)}
            className="inline-flex min-h-8 items-center gap-2 rounded-md text-xs font-medium text-slate-600 hover:text-sky-800"
          >
            仅看可比项
            <span
              aria-hidden
              className={
                "flex h-4 w-7 items-center rounded-full p-0.5 " +
                (onlyDirect ? "justify-end bg-sky-700" : "bg-slate-400")
              }
            >
              <span className="size-3 rounded-full bg-white" />
            </span>
          </button>
        )}
      </div>
      {!rows.length ? (
        <p className="py-8 text-center text-sm text-slate-500" role="status">
          {baseline && onlyDirect
            ? "两届暂无可直接对比的毕业要求。"
            : "暂无毕业要求数据。"}
        </p>
      ) : (
        <>
          <div
            className="overflow-x-auto rounded-xl border border-slate-200 bg-gradient-to-b from-slate-50/70 to-white pb-3"
            role="region"
            aria-label="毕业要求达成度柱状图"
          >
            <div
              className="pt-7 pr-2 pl-12"
              style={{ minWidth: rows.length * (hasPairs ? 72 : 66) + 56 }}
            >
              <div
                className="relative isolate grid tabular-nums"
                style={{
                  gridTemplateColumns: `repeat(${rows.length},minmax(0,1fr))`,
                }}
              >
                <PlotGuides current={current.threshold} other={secondary} />
                {rows.map((row) => {
                  const paired = Boolean(baseline && row.previous !== null);
                  const label = [
                    `毕业要求 ${row.id} ${row.name}`,
                    description(current, row.value),
                    baseline && paired && description(baseline, row.previous),
                    baseline && row.hint,
                  ]
                    .filter(Boolean)
                    .join("，");
                  return (
                    <button
                      key={row.id}
                      type="button"
                      title={label}
                      aria-label={label}
                      aria-pressed={row.id === selected}
                      onClick={() => onSelect(row.id)}
                      className="flex min-w-0 flex-col items-center rounded-lg text-xs text-slate-600 outline-offset-[-2px] hover:bg-sky-50/70 aria-pressed:bg-sky-100/70 aria-pressed:ring-1 aria-pressed:ring-sky-300 aria-pressed:ring-inset"
                    >
                      <span
                        className="flex w-full items-end justify-center gap-4 border-b border-slate-200"
                        style={{ height: plotHeight }}
                      >
                        <Bar
                          threshold={current.threshold}
                          value={row.value}
                          paired={paired}
                        />
                        {paired && <Bar value={row.previous} paired />}
                      </span>
                      <strong className="mt-2 text-slate-700">
                        GR{row.id}
                      </strong>
                      <span className="w-full truncate px-0.5 text-[11px]">
                        {row.name.split(/[：:]/)[0]}
                      </span>
                      {baseline && row.hint && (
                        <span className="mt-0.5 max-w-full truncate rounded bg-sky-50 px-1 text-[10.5px] text-sky-900">
                          {row.hint}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <i className="size-2.5 rounded-xs bg-sky-700" />
              {current.name}达标
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="size-2.5 rounded-xs bg-orange-500" />
              {current.name}未达标
            </span>
            {baseline && hasPairs && (
              <span className="inline-flex items-center gap-1.5">
                <i className="size-2.5 rounded-xs bg-slate-300" />
                {baseline.name}达成度
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <i className="w-6 border-t-2 border-dashed border-red-600!" />
              {baseline
                ? secondary === undefined
                  ? "两届"
                  : current.name
                : ""}
              达标线 {thresholdLabel(current.threshold)}
            </span>
            {baseline && secondary !== undefined && (
              <span className="inline-flex items-center gap-1.5">
                <i className="w-6 border-t border-dashed border-slate-500!" />
                {baseline.name}达标线 {thresholdLabel(secondary)}
              </span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
