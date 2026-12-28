"use client";

import { useEffect, useState } from "react";
import { AiTaskProgressCard } from "@/components/ui/ai-task-progress-card";

export type AiJobPhase = "submitting" | "queued" | "running" | "succeeded";

// 后台只在阶段切换或每题结束时更新。逐点追赶真实进度，等待时逐渐放慢。
export function aiJobTickDelay(
  value: number,
  phase: AiJobPhase,
  reported?: number,
) {
  if (value >= 100) return null;
  if (value === 1) return 350;
  if (phase === "succeeded") return 25;
  const target = Math.min(99, Math.max(1, Math.floor(reported ?? 0)));
  if (value < target) return 45;
  const ceiling =
    phase === "submitting"
      ? 6
      : phase === "queued"
        ? 15
        : reported === undefined
          ? 96
          : Math.min(99, target + 15);
  if (value >= ceiling) return null;
  const fraction = (value - target) / (ceiling - target);
  return Math.round(400 + 6000 * fraction ** 3);
}

export function AiJobProgress({
  title,
  phase,
  reported,
  subtitle,
  runningLabel,
  successLabel,
}: {
  title: string;
  phase: AiJobPhase;
  reported?: number;
  subtitle: string;
  runningLabel: string;
  successLabel: string;
}) {
  const [value, setValue] = useState(1);
  useEffect(() => {
    const delay = aiJobTickDelay(value, phase, reported);
    if (delay === null) return;
    const timer = window.setTimeout(() => setValue(value + 1), delay);
    return () => window.clearTimeout(timer);
  }, [value, phase, reported]);

  const status = {
    submitting: "正在提交",
    queued: "排队中",
    running: runningLabel,
    succeeded: "正在整理结果",
  }[phase];

  return (
    <AiTaskProgressCard
      title={title}
      statusLabel={value === 100 ? successLabel : `${status} · 预估进度`}
      progress={value}
      subtitle={subtitle}
    />
  );
}
