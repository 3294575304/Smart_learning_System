"use client";

import { useId } from "react";
import styles from "./teacher-assistant-mascot.module.css";

/**
 * 方案 1：智学星辉光球 AI 形象（蓝紫渐变星芒 + 微光呼吸）。
 */
export function TeacherAssistantMascot({
  greeting = false,
}: {
  greeting?: boolean;
}) {
  const gradId = useId();
  return (
    <svg
      viewBox="0 0 72 72"
      className="size-11 shrink-0"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0284c7" />
          <stop offset="55%" stopColor="#4f46e5" />
          <stop offset="100%" stopColor="#7c3aed" />
        </linearGradient>
      </defs>
      <circle cx="36" cy="36" r="34" fill={`url(#${gradId})`} />
      <circle
        cx="25"
        cy="22"
        r="14"
        fill="#ffffff"
        fillOpacity="0.16"
      />
      <g className={greeting ? styles.greeting : undefined}>
        <path
          d="M36 14L40.8 29.2L56 34L40.8 38.8L36 54L31.2 38.8L16 34L31.2 29.2L36 14Z"
          fill="#ffffff"
        />
        <circle cx="51" cy="21" r="3.4" fill="#bae6fd" />
        <circle cx="22" cy="49" r="2.2" fill="#e0e7ff" fillOpacity="0.85" />
      </g>
    </svg>
  );
}
