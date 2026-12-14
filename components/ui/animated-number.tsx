"use client";

import React, { useEffect, useState } from "react";

interface AnimatedNumberProps {
  value: number | null | undefined;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  fallback?: string;
  durationMs?: number;
  className?: string;
}

/**
 * 数值初始化滚动动画（SSR 安全，首帧直接输出目标值，客户端挂载后从 0 平滑缓动到位）。
 */
export function AnimatedNumber({
  value,
  decimals = 0,
  prefix = "",
  suffix = "",
  fallback = "—",
  durationMs = 650,
  className,
}: AnimatedNumberProps) {
  const [displayValue, setDisplayValue] = useState<number | null>(
    value ?? null,
  );

  useEffect(() => {
    if (value === null || value === undefined || Number.isNaN(value)) {
      setDisplayValue(null);
      return;
    }

    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setDisplayValue(value);
      return;
    }

    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(value * eased);
      if (progress < 1) {
        frame = window.requestAnimationFrame(tick);
      } else {
        setDisplayValue(value);
      }
    };

    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [value, durationMs]);

  if (displayValue === null || value === null || value === undefined) {
    return <span className={className}>{fallback}</span>;
  }

  return (
    <span className={`tabular-nums ${className ?? ""}`}>
      {prefix}
      {displayValue.toFixed(decimals)}
      {suffix}
    </span>
  );
}
