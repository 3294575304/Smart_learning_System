"use client";

import { ArrowLeft, Plus, RefreshCw, UserPlus, Users, X } from "lucide-react";
import type { WorkbenchData } from "@/services/super-admin/workbench-types";
import type { SchoolAdminDirectoryQuery } from "@/services/super-admin/directory-schemas";
import {
  DirectoryContext,
  useWorkbench,
  type Entry,
} from "./directory-context";
import { chinaTime } from "./directory-model";
import { AdminDirectory } from "./admin-directory";
import { SchoolOverview } from "./school-overview";
import { DirectoryDialogs } from "./directory-dialogs";
import "./directory.css";
import "./admin-directory.css";

export function SchoolAdminDirectory({
  data,
  query,
  entry = {},
}: {
  data: WorkbenchData;
  query: SchoolAdminDirectoryQuery;
  entry?: Entry;
}) {
  const ctx = useWorkbench(data, query, entry);
  const {
    all,
    setAll,
    open,
    refresh,
    busy,
    message,
    setMessage,
    error,
    dialog,
    stale,
  } = ctx;
  const warning = stale || Boolean(error && !dialog);
  return (
    <DirectoryContext.Provider value={ctx}>
      <section className="school-desk" aria-label="合作学校和管理员">
        <div className="z-page" aria-busy={busy}>
          <header className="z-row z-heading">
            <div>
              <h1>{all ? "全部管理员" : "合作学校和管理员"}</h1>
              <div className="z-faint sd-time" role="status">
                {busy
                  ? "正在处理…"
                  : "数据更新于 " +
                    chinaTime(ctx.data.updatedAt) +
                    "（北京时间）"}
              </div>
            </div>
            <div className="z-actions">
              <button
                onClick={() => void refresh()}
                disabled={busy}
                data-act="refresh"
                aria-label="刷新数据"
                title="刷新数据"
              >
                <RefreshCw className={busy ? "animate-spin" : ""} />
              </button>
              <button
                onClick={() => {
                  setAll(!all);
                  setMessage("");
                  ctx.setError("");
                }}
              >
                {all ? (
                  <>
                    <ArrowLeft />
                    返回学校目录
                  </>
                ) : (
                  <>
                    <Users />
                    全部管理员
                  </>
                )}
              </button>
              <button
                className="z-primary"
                onClick={() =>
                  open(
                    all
                      ? {
                          kind: "create",
                          schoolId: ctx.schools.find(
                            (s) =>
                              s.id === ctx.adminFilters.schoolId && !s.pausedAt,
                          )?.id,
                        }
                      : { kind: "school" },
                  )
                }
              >
                {all ? (
                  <>
                    <UserPlus />
                    新建管理员
                  </>
                ) : (
                  <>
                    <Plus />
                    添加学校
                  </>
                )}
              </button>
            </div>
          </header>
          {(warning || message) && (
            <div className="sd-note" role={warning ? "alert" : "status"}>
              <span>
                {message}{" "}
                {warning &&
                  (error && !dialog
                    ? error
                    : "目录刷新失败，数据可能已变化，请稍后刷新。")}
              </span>
              {warning ? (
                <button
                  className="z-link"
                  disabled={busy}
                  onClick={() => void refresh()}
                >
                  重新加载
                </button>
              ) : (
                <button
                  aria-label="关闭提示"
                  className="z-icon"
                  onClick={() => setMessage("")}
                >
                  <X />
                </button>
              )}
            </div>
          )}
          {all ? <AdminDirectory /> : <SchoolOverview />}
        </div>
        {dialog && <DirectoryDialogs key={dialog.kind} dialog={dialog} />}
      </section>
    </DirectoryContext.Provider>
  );
}
