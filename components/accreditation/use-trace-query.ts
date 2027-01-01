"use client";
import { useEffect, useState } from "react";
import type {
  TraceEvent,
  TraceProof,
} from "@/services/accreditation/evaluation-trace";
type Result = {
  events?: TraceEvent[];
  proofs?: TraceProof[];
  complete?: boolean;
};
type Request = { query: string; result?: Result; error?: string };
export function useTraceQuery(query: string, source?: object) {
  const [attempt, retry] = useState(0);
  const [response, setResponse] = useState<Request>();
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    async function read() {
      try {
        const r = await fetch("/api/accreditation/trace?" + query, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!r.ok) {
          const error =
            r.status === 401
              ? "登录已过期，请重新登录。"
              : r.status === 403 || r.status === 404
                ? "没有权限或追溯记录已不可用。"
                : "读取追溯记录失败。";
          setResponse({ query, error });
          return;
        }
        const body: { success: boolean; data: Result } = await r.json();
        if (!body.success) throw Error();
        if (!controller.signal.aborted)
          setResponse({ query, result: body.data });
      } catch {
        if (!controller.signal.aborted)
          setResponse({ query, error: "无法读取追溯记录，请检查网络。" });
      }
    }
    void read();
    return () => controller.abort();
  }, [query, source, attempt]);
  const active = query && response?.query === query ? response : undefined;
  return {
    data: active?.result,
    error: active?.error,
    loading: !!query && !active,
    retry() {
      setResponse(undefined);
      retry((n) => n + 1);
    },
  };
}
export function traceDate(iso: string) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}
