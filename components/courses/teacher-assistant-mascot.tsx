"use client";

import React, { useId } from "react";
import styles from "./teacher-assistant-mascot.module.css";

/**
 * 进化 3：智学星辉光球（克制星云蓝 #0284c7 → #2563eb → #4f46e5 + 柔光微浮），
 * 教师端与学生端统一共用此核心形象。
 */
export function TeacherAssistantMascot({
  greeting = false,
  thinking = false,
  className = "size-11 shrink-0",
}: {
  greeting?: boolean;
  thinking?: boolean;
  className?: string;
}) {
  const gradId = useId();
  return (
    <svg
      viewBox="0 0 72 72"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0284c7" />
          <stop offset="55%" stopColor="#2563eb" />
          <stop offset="100%" stopColor="#4f46e5" />
        </linearGradient>
      </defs>
      <circle cx="36" cy="36" r="34" fill={`url(#${gradId})`} />
      <circle cx="25" cy="22" r="14" fill="#ffffff" fillOpacity="0.17" />
      <g
        className={`${styles.starGroup} ${
          thinking ? styles.thinkingSpin : greeting ? styles.greeting : ""
        }`}
      >
        <path
          d="M36 14L40.8 29.2L56 34L40.8 38.8L36 54L31.2 38.8L16 34L31.2 29.2L36 14Z"
          fill="#ffffff"
        />
        <circle cx="51" cy="21" r="3.4" fill="#bae6fd" />
        <circle cx="22" cy="49" r="2.2" fill="#dbeafe" fillOpacity="0.88" />
      </g>
    </svg>
  );
}

/** 精致细流光星轨 + 双微星点（替代旧版粗虚线外框） */
export function StarlightOrbitRing() {
  return (
    <svg
      aria-hidden="true"
      className={styles.orbitRing}
      fill="none"
      focusable="false"
      viewBox="0 0 80 80"
    >
      <circle
        cx="40"
        cy="40"
        r="37"
        stroke="rgba(59, 130, 246, 0.48)"
        strokeDasharray="18 7 4 7"
        strokeLinecap="round"
        strokeWidth="1.3"
      />
      <circle cx="40" cy="3" r="2.3" fill="#0284c7" />
      <circle cx="72" cy="58" r="1.6" fill="#2563eb" opacity="0.82" />
    </svg>
  );
}
