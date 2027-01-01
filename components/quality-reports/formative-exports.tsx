"use client";

import { Download, Loader2 } from "lucide-react";
import { useState } from "react";
import { GradeTemplateButton } from "./grade-template-dialog";
import type { FormativeExport as Format } from "@/services/quality-reports/formative-workbook";
import {
  STANDALONE_REPORT_BASE,
  standaloneSecondaryBtnClass,
} from "./standalone-workspace-types";

const labels = { attainment: "课程目标达成度表", regular: "总评成绩表" };

async function downloadTable(body: FormData, format: Format) {
  const response = await fetch(`${STANDALONE_REPORT_BASE}/export`, {
    method: "POST",
    body,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error ?? "导出失败，请重试。");
  }
  const filename = response.headers
    .get("Content-Disposition")
    ?.match(/filename\*=UTF-8''(.+)$/iu)?.[1];
  if (!filename) throw new Error("没有收到表格，请重新登录后重试。");
  const link = document.createElement("a");
  link.download = decodeURIComponent(filename);
  link.href = URL.createObjectURL(await response.blob());
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  return `${labels[format]}已开始下载。`;
}

export function FormativeExports({
  totalCount,
  synced,
  busy,
  onBusyChange,
  createBody,
}: {
  totalCount: number;
  synced: boolean;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  createBody: () => FormData;
}) {
  const [pending, setPending] = useState<Format | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function startDownload(format: Format) {
    if (busy || !synced || pending) return;
    setPending(format);
    onBusyChange(true);
    setError("");
    setMessage("");
    try {
      const body = createBody();
      body.set("format", format);
      setMessage(await downloadTable(body, format));
    } catch (reason) {
      setError(
        reason instanceof Error && !(reason instanceof TypeError)
          ? reason.message
          : "下载失败，请检查网络后重试。",
      );
    } finally {
      onBusyChange(false);
      setPending(null);
    }
  }

  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3 text-xs text-slate-600">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-slate-800">
          导出全班 Excel（{totalCount} 人）
        </span>
        <div className="flex flex-wrap gap-2">
          <GradeTemplateButton disabled={busy || !synced || pending !== null} createBody={createBody} />
          {(["attainment", "regular"] as const).map((format) => (
            <button
              key={format}
              type="button"
              disabled={busy || !synced || pending !== null}
              onClick={() => void startDownload(format)}
              className={standaloneSecondaryBtnClass}
            >
              {pending === format ? (
                <Loader2 aria-hidden className="size-3.5 animate-spin" />
              ) : (
                <Download aria-hidden className="size-3.5" />
              )}
              {pending === format ? "正在导出…" : `导出${labels[format]}`}
            </button>
          ))}
        </div>
      </div>
      <p role="status" className={synced ? "text-slate-600" : "text-amber-800"}>
        {synced
          ? "按全部考核分项的原权重计算总评，四舍五入取整后导出。"
          : "成绩或配置已变化，请重新试算后导出。"}
      </p>
      {synced && error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {synced && message && (
        <p role="status" className="text-emerald-700">
          {message}
        </p>
      )}
    </div>
  );
}
