"use client";
import { useState } from "react";
export function CreationMemoryNotice({
  memoryStatus,
  onRestart,
}: {
  memoryStatus: string;
  onRestart: () => void;
}) {
  const [confirmRestart, setConfirmRestart] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-100 bg-sky-50/60 px-4 py-2 text-xs text-slate-700">
      <span role="status">
        {memoryStatus}
        {memoryStatus.startsWith("已") &&
          " · 仅保存在当前浏览器，关闭标签页后可恢复"}
      </span>
      {confirmRestart ? (
        <div className="flex flex-wrap items-center gap-3">
          <span>清除本次编辑并重新填写？</span>
          <button
            type="button"
            className="font-medium text-slate-700"
            onClick={() => setConfirmRestart(false)}
          >
            取消
          </button>
          <button
            type="button"
            className="font-semibold text-rose-700"
            onClick={() => {
              onRestart();
            }}
          >
            确认清除
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="font-semibold text-sky-800 hover:underline"
          onClick={() => setConfirmRestart(true)}
        >
          重新填写
        </button>
      )}
    </div>
  );
}
