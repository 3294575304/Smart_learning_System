"use client";
import Link from "next/link";
import { AdminBackLink } from "@/components/dashboard/admin-back-link";
import { useEffect, useState } from "react";
import {
  BarChart3,
  FileText,
  LayoutGrid,
  MapPinned,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { requestAdminApi } from "@/components/admin/request-api";
import type { UsageOverview } from "@/services/super-admin/usage-overview-types";
import type { UsageSchoolChoice } from "@/services/super-admin/usage-schools";
import { SchoolPicker, DateFilter, recentDays } from "./filters";
import { UsageGuide } from "./usage-guide";
import { UsageReports } from "./reports";
import { UsageAnalytics } from "./overview";
import { initialTable, type Destination } from "./model";
import "./usage.css";

const tabs = [
  ["学校对比", LayoutGrid],
  ["AI 功能与时段", BarChart3],
  ["教学质量报告", FileText],
  ["成本与异常", Wallet],
] as const;

function Analytics({
  query,
  current,
  tab,
  feature,
  onFeature,
  table,
  setTable,
  go,
  retry,
}: Omit<React.ComponentProps<typeof UsageAnalytics>, "data"> & {
  query: string;
  retry: () => void;
}) {
  const [state, setState] = useState<UsageOverview | string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void requestAdminApi<UsageOverview>("/api/super-admin/usage?" + query, {
      cache: "no-store",
      signal: controller.signal,
    }).then((result) => {
      if (!controller.signal.aborted)
        setState(result.success ? result.data : result.error || "统计加载失败");
    });
    return () => controller.abort();
  }, [query]);
  if (state === null)
    return (
      <div className="usage-panel" role="status">
        正在汇总学校与 AI 调用记录…
      </div>
    );
  if (typeof state === "string")
    return (
      <div className="usage-panel" role="alert">
        {state}{" "}
        <button type="button" className="usage-link" onClick={retry}>
          重试
        </button>
      </div>
    );
  return (
    <UsageAnalytics
      current={current}
      data={state}
      tab={tab}
      feature={feature}
      onFeature={onFeature}
      table={table}
      setTable={setTable}
      go={go}
    />
  );
}

export function UsageDashboard({
  schools,
  today,
  initialSchool,
  initialTab = 0,
  region,
  from,
  missingSchool,
}: {
  schools: UsageSchoolChoice[];
  today: string;
  initialSchool?: string;
  initialTab?: number;
  region?: string;
  from?: "showcase" | "workbench";
  missingSchool?: boolean;
}) {
  const [range, setRange] = useState(() => recentDays(today, 7));
  const [where, setWhere] = useState<Destination>({
    tab: initialTab,
    schoolId: initialSchool,
  });
  const [back, setBack] = useState<Destination | null>(null);
  const [table, setTable] = useState(initialTable);
  const [stamp, setStamp] = useState(0);
  const { tab, schoolId, feature } = where;
  const [dismissed, setDismissed] = useState(false);
  const period = range.from + " 至 " + range.to;
  const query = new URLSearchParams({
    ...range,
    ...(schoolId ? { schoolId } : {}),
  }).toString();
  const refresh = () => setStamp((s) => s + 1);
  function go(target: Destination) {
    if (tab === 0 || !back) setBack(where);
    setWhere(target);
  }
  function resetSchool(id?: string) {
    setDismissed(true);
    setBack(null);
    setTable(initialTable);
    setWhere({ tab, schoolId: id });
  }
  return (
    <div className="usage-dashboard usage-stack">
      <div className="u-header">
        <div className="u-split">
          <div>
            <h1>各校使用与 AI 调用统计</h1>
            <p className="usage-muted">
              {period} · 北京时间 ·{" "}
              {tab === 2 ? "按报告申请时间" : "按调用记录时间"}
            </p>
          </div>
          <div className="u-tools">
            <SchoolPicker
              schools={schools}
              selected={schoolId}
              onChange={resetSchool}
            />
            <DateFilter
              value={range}
              today={today}
              onChange={(next) => {
                setRange(next);
                setBack(null);
                setTable(initialTable);
                setWhere({ tab, schoolId });
              }}
            />
            <button type="button" className="u-btn" onClick={refresh}>
              <RefreshCw size={15} />
              刷新
            </button>
            <UsageGuide period={period} />
            {from === "showcase" ? (
              <AdminBackLink
                className="u-btn"
                href={region ? "/super-admin/showcase?region=" + region : "/super-admin/showcase"}
                label={region ? "返回学校分布" : "返回系统应用情况"}
              />
            ) : (
              <Link href="/super-admin/showcase?from=usage" className="u-btn">
                <MapPinned size={15} />
                系统应用情况
              </Link>
            )}
            {from === "workbench" && (
              <AdminBackLink className="u-btn" href="/super-admin" label="返回超级管理员工作台" />
            )}
          </div>
        </div>
        <nav aria-label="使用统计分类" className="u-tabs">
          {tabs.map(([name, Icon], i) => (
            <button
              key={name}
              type="button"
              aria-pressed={tab === i}
              onClick={() => {
                if (i === tab) return;
                if (i === 0 && back?.tab === 0) {
                  setWhere(back);
                  setBack(null);
                  return;
                }
                setWhere({ tab: i, schoolId });
                if (i === 0) setBack(null);
              }}
            >
              <Icon size={16} aria-hidden />
              {name}
            </button>
          ))}
        </nav>
      </div>
      {back && (
        <div>
          <button
            type="button"
            className="usage-link"
            onClick={() => {
              setWhere(back);
              setBack(null);
            }}
          >
            ← 返回{tabs[back.tab][0]}
          </button>
        </div>
      )}
      {missingSchool && !dismissed ? (
        <div className="usage-panel" role="alert">
          所选学校不存在，请重新选择学校或{" "}
          <button
            type="button"
            className="usage-link"
            onClick={() => resetSchool()}
          >
            查看全部学校
          </button>
        </div>
      ) : tab === 2 ? (
        <UsageReports
          key={query}
          initialStatus={feature === "fallback" ? "fallback" : undefined}
          refreshKey={stamp}
          {...range}
          schoolId={schoolId}
        />
      ) : (
        <Analytics
          current={schoolId}
          key={query + ":" + stamp}
          query={query}
          tab={tab}
          table={table}
          setTable={setTable}
          go={go}
          retry={refresh}
          feature={feature ?? ""}
          onFeature={(value) => setWhere({ ...where, feature: value })}
        />
      )}
    </div>
  );
}
