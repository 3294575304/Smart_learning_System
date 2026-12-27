"use client";

import { useSearchParams } from "next/navigation";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  panelKeyFromLocation,
  parseStudentCourseLocation,
  type WorkspacePanelKey,
} from "@/services/courses/student-workspace";

export type { WorkspacePanelKey };

const CACHE_TTL_MS = 90_000;

interface CachedPanelEntry {
  node: ReactNode;
  cachedAt: number;
}

interface CourseWorkspaceDeckContextValue {
  activePanelKey: WorkspacePanelKey;
  urlPanelKey: WorkspacePanelKey;
  pendingKey: WorkspacePanelKey | null;
  isCached: (key: WorkspacePanelKey) => boolean;
  tryInstantSwitch: (targetKey: WorkspacePanelKey, href: string) => boolean;
}

const CourseWorkspaceDeckContext =
  createContext<CourseWorkspaceDeckContextValue | null>(null);

export function useCourseWorkspaceDeck() {
  return useContext(CourseWorkspaceDeckContext);
}

/**
 * 课程学习中心常驻画布容器：
 * 1. 保留左侧工作区导航常驻，不在切换 4 大工作区时卸载重建；
 * 2. 缓存近期（90s 内）已访问的工作区画布，往返切换 0ms 秒切且保留滚动/展开状态；
 * 3. 首次切换未缓存工作区时，立即乐观高亮目标导航并在画布顶部展示细腻进度条，避免“点了没反应”的卡顿感。
 */
export function CourseWorkspaceDeck({
  scopeKey,
  serverPanelKey,
  serverPanel,
  rail,
}: {
  scopeKey: string;
  serverPanelKey: WorkspacePanelKey;
  serverPanel: ReactNode;
  rail: ReactNode;
}) {
  const searchParams = useSearchParams();
  const mountedAtRef = useRef<number>(0);
  const lastScopeRef = useRef<string>(scopeKey);
  const lastVisibleKeyRef = useRef<WorkspacePanelKey>(serverPanelKey);

  const [cache, setCache] = useState<
    Partial<Record<WorkspacePanelKey, CachedPanelEntry>>
  >(() => ({
    [serverPanelKey]: { node: serverPanel, cachedAt: 0 },
  }));
  const [pendingKey, setPendingKey] = useState<WorkspacePanelKey | null>(null);

  useEffect(() => {
    mountedAtRef.current = Date.now();
  }, []);

  // 服务端新面板送达（或 router.refresh 更新）时写入缓存并解除等待态
  useEffect(() => {
    const now = Date.now();
    if (lastScopeRef.current !== scopeKey) {
      lastScopeRef.current = scopeKey;
      setCache({
        [serverPanelKey]: { node: serverPanel, cachedAt: now },
      });
      setPendingKey(null);
      return;
    }
    setCache((prev) => ({
      ...prev,
      [serverPanelKey]: { node: serverPanel, cachedAt: now },
    }));
    setPendingKey((current) => (current === serverPanelKey ? null : current));
  }, [scopeKey, serverPanelKey, serverPanel]);

  const parsedLocation = parseStudentCourseLocation(
    searchParams.get("tab") ?? undefined,
    searchParams.get("section") ?? undefined,
  );
  const urlPanelKey: WorkspacePanelKey = parsedLocation
    ? panelKeyFromLocation(parsedLocation)
    : serverPanelKey;

  // 若当前 URL 对应的面板已经在缓存中，确保退出 pending 态
  useEffect(() => {
    if (pendingKey && pendingKey === urlPanelKey && cache[urlPanelKey]) {
      setPendingKey(null);
    }
  }, [pendingKey, urlPanelKey, cache]);

  // 合并最新服务端面板，保证 SSR / 首次水合与 router.refresh 立即呈现最新内容
  const effectivePanels = useMemo(() => {
    const merged: Partial<Record<WorkspacePanelKey, ReactNode>> = {};
    for (const [key, entry] of Object.entries(cache) as Array<
      [WorkspacePanelKey, CachedPanelEntry | undefined]
    >) {
      if (entry) merged[key] = entry.node;
    }
    merged[serverPanelKey] = serverPanel;
    return merged;
  }, [cache, serverPanelKey, serverPanel]);

  const isCached = useCallback(
    (key: WorkspacePanelKey) => {
      const entry = cache[key];
      if (!entry) return false;
      const ts = entry.cachedAt || mountedAtRef.current;
      return ts === 0 || Date.now() - ts < CACHE_TTL_MS;
    },
    [cache],
  );

  const tryInstantSwitch = useCallback(
    (targetKey: WorkspacePanelKey, href: string) => {
      const entry = cache[targetKey];
      const ts = entry ? entry.cachedAt || mountedAtRef.current : 0;
      const isFresh = Boolean(entry && (ts === 0 || Date.now() - ts < CACHE_TTL_MS));
      if (isFresh) {
        setPendingKey(null);
        if (
          typeof window !== "undefined" &&
          window.location.pathname + window.location.search !== href
        ) {
          window.history.pushState(null, "", href);
        }
        return true;
      }
      setPendingKey(targetKey);
      return false;
    },
    [cache],
  );

  const visibleKey: WorkspacePanelKey = effectivePanels[urlPanelKey]
    ? urlPanelKey
    : lastVisibleKeyRef.current && effectivePanels[lastVisibleKeyRef.current]
      ? lastVisibleKeyRef.current
      : serverPanelKey;

  lastVisibleKeyRef.current = visibleKey;

  const isSwitching =
    (pendingKey !== null && pendingKey !== visibleKey) ||
    !effectivePanels[urlPanelKey];

  const activePanelKey: WorkspacePanelKey = pendingKey ?? urlPanelKey;

  const contextValue = useMemo<CourseWorkspaceDeckContextValue>(
    () => ({
      activePanelKey,
      urlPanelKey,
      pendingKey,
      isCached,
      tryInstantSwitch,
    }),
    [activePanelKey, urlPanelKey, pendingKey, isCached, tryInstantSwitch],
  );

  const renderedEntries = Object.entries(effectivePanels) as Array<
    [WorkspacePanelKey, ReactNode]
  >;

  return (
    <CourseWorkspaceDeckContext.Provider value={contextValue}>
      <div className="grid items-start gap-6 lg:grid-cols-[248px_minmax(0,1fr)]">
        {rail}

        <div
          aria-busy={isSwitching || undefined}
          className="relative min-w-0 overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03),0_6px_20px_rgba(15,23,42,0.025)] sm:p-7"
        >
          {/* 首次加载未缓存工作区时顶部轻盈进度光带，不闪烁、不跳动 */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 top-0 h-[2.5px] overflow-hidden transition-opacity duration-150 ${
              isSwitching ? "opacity-100" : "opacity-0"
            }`}
          >
            <div className="notif-shimmer-bar h-full w-1/3 rounded-full bg-gradient-to-r from-sky-400 via-sky-600 to-sky-400" />
          </div>

          <div
            className={`transition-opacity duration-150 ${
              isSwitching ? "pointer-events-none opacity-65" : "opacity-100"
            }`}
          >
            {renderedEntries.map(([key, node]) => {
              const isCurrent = key === visibleKey;
              return (
                <div
                  key={key}
                  hidden={!isCurrent}
                  className={isCurrent ? "workspace-panel-enter" : undefined}
                >
                  {node}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </CourseWorkspaceDeckContext.Provider>
  );
}
