"use client";

import React, { Suspense, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const STATE_KEYS = [
  "tab",
  "status",
  "view",
  "classroomId",
  "courseId",
  "kind",
  "filter",
  "category",
  "mode",
  "masteryStatus",
] as const;

function RouteTransitionInner({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // 课程学习中心左侧工作区导航常驻且内置画布缓存切换，不再因 tab 变化卸载整页导致闪烁与丢缓存。
  const isCourseLearningCenter = pathname.endsWith("/learning-center");
  const stateSignature = (
    isCourseLearningCenter
      ? (["classroomId"] as const)
      : STATE_KEYS
  )
    .map((key) => {
      const val = searchParams.get(key);
      return val ? `${key}=${val}` : "";
    })
    .filter(Boolean)
    .join("&");

  const transitionKey = stateSignature
    ? `${pathname}?${stateSignature}`
    : pathname;

  return (
    <div
      key={transitionKey}
      data-chart-motion="true"
      style={{
        animation: stateSignature
          ? "slStateSwap 210ms cubic-bezier(0.22, 1, 0.36, 1) both"
          : "slRouteFade 180ms ease-out both",
      }}
    >
      {children}
    </div>
  );
}

/**
 * 通用路由与状态栏切换平滑转场包装组件。
 * 路径切换播放 180ms 轻量淡入；同页切换状态栏/筛选标签/课程时播放 210ms 轻柔上浮淡入，
 * 避免生硬闪烁，并通过 data-chart-motion 自动遵循系统“减弱动态效果”偏好。
 */
export function RouteTransition({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div data-chart-motion="true">{children}</div>}>
      <RouteTransitionInner>{children}</RouteTransitionInner>
    </Suspense>
  );
}
