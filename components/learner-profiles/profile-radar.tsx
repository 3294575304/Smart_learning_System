"use client";
import { useState } from "react";
import { DIMENSION_REGISTRY } from "@/services/learner-profiles/dimension-registry";
import type { RadarMetrics } from "@/services/learner-profiles/radar";
import styles from "./radar.module.css";

function point(i: number, r: number, count: number) {
  const angle = (2 * i * Math.PI) / count;
  return [
    250 + Math.round(Math.sin(angle) * r * 100) / 100,
    200 - Math.round(Math.cos(angle) * r * 100) / 100,
  ];
}
export function ProfileRadar({
  metrics: m,
  studentView = false,
  compact = false,
  dimensions,
}: {
  metrics: RadarMetrics;
  studentView?: boolean;
  compact?: boolean;
  dimensions: Record<string, unknown>;
}) {
  const [selected, select] = useState(studentView ? 0 : 1);
  function snapshot(key: string, field: string, label: string, note: string) {
    const source = dimensions[key];
    const raw =
      source && typeof source === "object"
        ? (source as Record<string, unknown>)[field]
        : null;
    const card = DIMENSION_REGISTRY.find((d) => d.key === key)?.build(
      source,
      studentView,
    );
    return {
      label,
      value: typeof raw === "number" && Number.isFinite(raw) ? raw : null,
      detail: card?.detail,
      note,
    };
  }
  const axes = [
    snapshot(
      "objectiveMastery",
      "conclusiveAverageMastery",
      "知识掌握度",
      "取证据充足的知识点掌握度均值，未评估知识点不计零分。",
    ),
    ...(studentView
      ? []
      : [
          {
            label: "OBJ 达成度",
            value: m.obj,
            detail: m.objectives.length + " 个课程目标有评分依据",
            note:
              "已公布的过程性评价按目标汇总后等权平均，不含问卷自评。" +
              m.objectives.map((o) => o.code + " " + o.value + "%").join("　"),
          },
        ]),
    snapshot(
      "programming",
      "passRate",
      "编程通过率",
      "最近正式判题满分通过的比例，不计公开运行。",
    ),
    {
      label: "作业得分率",
      value: m.score,
      detail: m.count
        ? m.count + " 份已公布作业 · " + m.earned + " / " + m.max + " 分"
        : "暂无已公布的有效作业成绩",
      note: "课程作业累计得分 ÷ 累计满分。每份取最新有效提交，仅计已公布成绩，不含考试、实验和练习。",
    },
    {
      label: "作业按时提交率",
      value: m.timely,
      detail: m.due
        ? m.due + " 份到期作业中 " + m.onTime + " 份按时提交"
        : "暂无到期课程作业",
      note: "截至原截止时间有有效提交的课程作业占比，逾期补交不算按时。",
    },
    snapshot(
      "attendance",
      "rate",
      "出勤率",
      "按已关闭考勤的课程规则折算，仅反映参与情况。",
    ),
  ];
  const points = axes.map(({ value }, i) =>
    value === null
      ? null
      : point(i, Math.min(100, Math.max(0, value)) * 1.32, axes.length),
  );
  const current = axes[selected];
  const format = (v: number | null) =>
    v === null ? (studentView ? "暂无数据" : "证据不足") : v + "%";

  const figure = (
    <figure className="text-brand">
      <svg
        viewBox="0 0 500 400"
        aria-hidden="true"
        className="mx-auto w-full max-w-[440px]"
      >
        {[5, 4, 3, 2, 1].map((n) => (
          <polygon
            key={n}
            points={axes
              .map((_, i) => point(i, n * 26.4, axes.length))
              .join(" ")}
            fill={n % 2 ? "#f5f9fc" : "white"}
            stroke="#d6e2ec"
          />
        ))}
        {axes.map((a, i) => (
          <line
            key={a.label}
            x1="250"
            y1="200"
            x2={point(i, 132, axes.length)[0]}
            y2={point(i, 132, axes.length)[1]}
            stroke="#cfdee9"
          />
        ))}
        <g className={styles.reveal}>
          {points.every(Boolean) && (
            <polygon
              points={points.join(" ")}
              fill="currentColor"
              fillOpacity=".14"
            />
          )}
          {points.map((p, i) => {
            const next = points[(i + 1) % axes.length];
            return p && next ? (
              <line
                key={i}
                x1={p[0]}
                y1={p[1]}
                x2={next[0]}
                y2={next[1]}
                stroke="currentColor"
                strokeWidth="2.5"
              />
            ) : null;
          })}
          {points.map(
            (p, i) =>
              p && (
                <circle
                  key={i}
                  cx={p[0]}
                  cy={p[1]}
                  r={selected === i ? 7 : 4.5}
                  fill="currentColor"
                  stroke="white"
                  strokeWidth="2"
                />
              ),
          )}
        </g>
        {[20, 40, 60, 80, 100].map((n) => (
          <text
            key={n}
            x="239"
            y={204 - 1.32 * n}
            textAnchor="end"
            fontSize="11"
            fill="var(--ink-soft)"
          >
            {n}
          </text>
        ))}
        {axes.map((a, i) => {
          const [x, y] = point(
            i,
            studentView ? (i === 0 ? 170 : 183) : i % 3 ? 210 : 170,
            axes.length,
          );
          return (
            <g
              key={a.label}
              onClick={() => select(i)}
              className="cursor-pointer"
              textAnchor="middle"
              fill={selected === i ? "currentColor" : "var(--ink)"}
              fontSize="16"
            >
              <text x={x} y={y - 4}>
                {a.label}
              </text>
              <text x={x} y={y + 17} fontWeight="600">
                {format(a.value)}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="text-ink-soft text-center text-xs">
        {studentView
          ? "五维能力独立统计，数据不足时保留缺口。"
          : "各维度独立统计，不合成总分。证据不足时保留缺口。"}
      </figcaption>
    </figure>
  );

  if (compact) {
    return <div className="mt-3">{figure}</div>;
  }

  return (
    <div className="mt-4 grid items-center gap-5 border-y border-slate-200 py-4 lg:grid-cols-2">
      {figure}
      <div className="min-w-0 lg:border-l lg:border-slate-200 lg:pl-5">
        {axes.map((a, i) => (
          <button
            key={a.label}
            type="button"
            aria-pressed={selected === i}
            onClick={() => select(i)}
            className="text-ink aria-pressed:text-brand-strong flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left hover:bg-slate-50 aria-pressed:bg-sky-50"
          >
            <span className="text-sm font-medium">
              {a.label}
              <span className="text-ink-soft block text-xs leading-5 font-normal">
                {a.detail}
              </span>
            </span>
            <span
              className={
                a.value === null
                  ? "text-ink-soft shrink-0 text-xs"
                  : "text-lg font-semibold tabular-nums"
              }
            >
              {format(a.value)}
            </span>
          </button>
        ))}
        <div
          aria-live="polite"
          className="text-ink-soft mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-5 wrap-anywhere"
        >
          <b className="text-ink block">{current.label} · 统计依据</b>
          {current.note}
        </div>
      </div>
    </div>
  );
}
