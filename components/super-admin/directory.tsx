"use client";

import { useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  History,
  Plus,
  RefreshCw,
  Search,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type { WorkbenchData } from "@/services/super-admin/workbench-types";
import type { SchoolAdminDirectoryQuery } from "@/services/super-admin/directory-schemas";
import {
  DirectoryContext,
  useDirectory,
  useWorkbench,
  type Entry,
} from "./directory-context";
import {
  adminState,
  chinaTime,
  dateTime,
  firstLogin,
  isEnabled,
  slicePage,
} from "./directory-model";
import { PasswordControls, Status, Pager } from "./directory-shared";
import { SchoolOverview } from "./school-overview";
import { DirectoryDialogs } from "./directory-dialogs";
import "./directory.css";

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
              <h1>合作学校和管理员</h1>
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
                  open(all ? { kind: "create" } : { kind: "school" })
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
          {all ? <AdminTable /> : <SchoolOverview />}
        </div>
        {dialog && <DirectoryDialogs key={dialog.kind} dialog={dialog} />}
      </section>
    </DirectoryContext.Provider>
  );
}

function AdminTable() {
  const { schools, lookup, data, query, open, select } = useDirectory();
  const [q, setQ] = useState(query.view === "ADMINS" ? query.keyword : "");
  const [school, setSchool] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(query.view === "ADMINS" ? query.page : 1);
  const filtered = data.admins.filter((a) => {
    const s = lookup.get(a.schoolId ?? "");
    return (
      (!school || school === a.schoolId) &&
      (!status || status === adminState(a, s)) &&
      [a.displayName, a.email ?? "", s?.name ?? ""].some((value) =>
        value.toLowerCase().includes(q.trim().toLowerCase()),
      )
    );
  });
  const rows = slicePage(filtered, page, 12);
  function clear() {
    setQ("");
    setSchool("");
    setStatus("");
    setPage(1);
  }
  return (
    <section className="z-surface sd-all" aria-label="全部管理员">
      <div className="z-filters">
        <label className="z-search">
          <Search />
          <input
            type="search"
            aria-label="搜索管理员"
            value={q}
            placeholder="姓名、邮箱或学校"
            maxLength={100}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <select
          aria-label="绑定学校"
          value={school}
          onChange={(e) => {
            setSchool(e.target.value);
            setPage(1);
          }}
        >
          <option value="">全部学校</option>
          {schools.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          aria-label="账号状态"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">全部状态</option>
          {["已启用", "待激活", "待改密", "已停用", "学校已暂停"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <button onClick={clear}>重置</button>
      </div>
      {!rows.items.length ? (
        <div className="z-empty">
          <h3>暂无符合条件的管理员</h3>
          <button className="z-link" onClick={clear}>
            清除筛选
          </button>
        </div>
      ) : (
        <table className="z-table">
          <thead>
            <tr>
              {["管理员", "账号状态", "绑定学校", "密码", "操作"].map((t) => (
                <th scope="col" key={t}>
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.items.map((a) => {
              const s = lookup.get(a.schoolId ?? "");
              const label = adminState(a, s);
              return (
                <tr key={a.id}>
                  <td>
                    <button
                      className="z-link z-name"
                      onClick={() => open({ kind: "profile", admin: a })}
                    >
                      {a.displayName}
                    </button>
                    <div className="z-faint">{a.email ?? "未设置邮箱"}</div>
                    <div className="z-faint">
                      最近登录 · {dateTime(a.lastLoginAt)}
                    </div>
                  </td>
                  <td className="z-place">
                    <Status warning={label !== "已启用"}>{label}</Status>
                  </td>
                  <td className="z-org" data-label="绑定学校">
                    {s ? (
                      <button
                        className="z-link"
                        onClick={() => select(s.id, true)}
                      >
                        {s.name}
                      </button>
                    ) : (
                      "未绑定学校"
                    )}
                  </td>
                  <td className="pw-cell" data-label="密码">
                    {s && !s.pausedAt && isEnabled(a) ? (
                      <PasswordControls admin={a} compact />
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>
                    <div className="z-links">
                      {s &&
                        (s.pausedAt ? (
                          <button
                            className="z-link"
                            onClick={() => open({ kind: "resume", school: s })}
                          >
                            恢复合作
                          </button>
                        ) : !isEnabled(a) ? (
                          <button
                            className="z-link"
                            onClick={() => open({ kind: "enable", admin: a })}
                          >
                            启用
                          </button>
                        ) : !firstLogin(a) && !a.handoverFromId ? (
                          <button
                            className="z-link"
                            onClick={() => open({ kind: "handover", admin: a })}
                          >
                            交接
                          </button>
                        ) : null)}
                      <button
                        className="z-link"
                        aria-label={a.displayName + "更多操作"}
                        onClick={() => open({ kind: "account", admin: a })}
                      >
                        <ChevronDown />
                        更多
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="z-footer">
        <span aria-live="polite">共 {filtered.length} 位管理员</span>
        <Pager {...rows} go={setPage} />
        <button
          className="z-link"
          onClick={() => open({ kind: "members", list: "history" })}
        >
          <History />
          操作记录
        </button>
      </div>
    </section>
  );
}
