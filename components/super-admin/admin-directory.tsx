"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  History,
  RotateCcw,
  School as SchoolIcon,
  Search,
  SearchX,
} from "lucide-react";
import { useDirectory } from "./directory-context";
import {
  adminDirectoryPage,
  adminPageSizes,
  adminState,
  dateTime,
  defaultAdminFilters,
  firstLogin,
  isEnabled,
  resizeAdminPage,
  type Admin,
  type AdminFilters,
} from "./directory-model";
import { PasswordControls } from "./directory-shared";

type Results = ReturnType<typeof adminDirectoryPage>;

export function AdminDirectory() {
  const {
    data,
    schools,
    lookup,
    adminFilters: filters,
    setAdminFilters,
    open,
    setMessage,
  } = useDirectory();
  const search = useRef<HTMLInputElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const rows = useMemo(
    () => adminDirectoryPage(data.admins, lookup, filters),
    [data.admins, lookup, filters],
  );
  const filtered = Boolean(
    filters.keyword || filters.schoolId || filters.status !== "全部",
  );
  function update(change: Partial<AdminFilters>) {
    setMessage("");
    setAdminFilters({ ...filters, page: 1, ...change });
  }
  function clear() {
    update({ ...defaultAdminFilters, size: filters.size });
    search.current?.focus();
  }
  useEffect(() => {
    if (view.current) view.current.scrollTop = 0;
    if (rows.page !== filters.page)
      setAdminFilters({ ...filters, page: rows.page });
  }, [filters, rows.page, setAdminFilters]);

  return (
    <section className="z-surface sd-all" aria-label="全部管理员">
      <div className="ad-states" role="group" aria-label="按账号状态筛选">
        {rows.states.map(({ name, count }) => (
          <button
            key={name}
            className="ad-tab"
            aria-pressed={filters.status === name}
            onClick={() => update({ status: name })}
          >
            {name} <span>{count}</span>
          </button>
        ))}
      </div>
      <div className="ad-filters">
        <label className="z-search">
          <Search />
          <input
            ref={search}
            type="search"
            aria-label="搜索管理员"
            placeholder="搜索姓名、邮箱或学校"
            maxLength={100}
            value={filters.keyword}
            onChange={(e) => update({ keyword: e.target.value })}
          />
        </label>
        <select
          aria-label="绑定学校"
          value={filters.schoolId}
          onChange={(e) => update({ schoolId: e.target.value })}
        >
          <option value="">全部学校</option>
          {schools.map((school) => (
            <option key={school.id} value={school.id}>
              {school.name}
            </option>
          ))}
        </select>
        <select
          className="ad-state"
          aria-label="账号状态"
          value={filters.status}
          onChange={(e) =>
            update({ status: rows.states[e.target.selectedIndex].name })
          }
        >
          {rows.states.map(({ name, count }) => (
            <option key={name} value={name}>
              {name === "全部" ? "全部状态" : name} {count}
            </option>
          ))}
        </select>
        <button
          className="z-link ad-clear"
          disabled={!filtered}
          onClick={clear}
        >
          <RotateCcw />
          重置筛选
        </button>
        <button
          className="z-link ad-history"
          onClick={() => open({ kind: "members", list: "history" })}
        >
          <History />
          操作记录
        </button>
      </div>
      <div
        ref={view}
        className="ad-rows"
        role="region"
        aria-label="管理员列表"
        tabIndex={0}
      >
        <table className="ad-table" aria-label="全部管理员">
          <colgroup>
            <col className="ad-person-col" />
            <col />
            <col className="ad-status-col" />
            <col className="ad-login-col" />
            <col className="ad-pw-col" />
            <col className="ad-ops-col" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">管理员</th>
              <th scope="col">绑定学校</th>
              <th scope="col">账号状态</th>
              <th scope="col" className="ad-login">
                最近登录
              </th>
              <th scope="col">密码状态</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.items.map((a) => (
              <AdminRow key={a.id} admin={a} />
            ))}
          </tbody>
        </table>
        {!rows.total && (
          <div className="ad-empty" role="status">
            <SearchX />
            <h3>{filtered ? "没有符合条件的管理员" : "暂无管理员"}</h3>
            {filtered && (
              <button className="z-link" onClick={clear}>
                清除筛选
              </button>
            )}
          </div>
        )}
      </div>
      <div className="ad-footer">
        <div className="ad-tally">
          <span aria-live="polite" aria-atomic="true">
            共 {rows.total} 位
          </span>
          <select
            className="ad-size"
            aria-label="每页管理员人数"
            value={filters.size}
            onChange={(e) => {
              const size = adminPageSizes[e.target.selectedIndex];
              update({
                size,
                page: resizeAdminPage(rows.page, filters.size, size),
              });
            }}
          >
            {adminPageSizes.map((size) => (
              <option key={size} value={size}>
                {size} 位 / 页
              </option>
            ))}
          </select>
          <ScrollHint view={view} rows={rows} />
        </div>
        {rows.total > 0 && (
          <nav className="ad-pages" aria-label="全部管理员分页">
            <button
              disabled={rows.page === 1}
              onClick={() => update({ page: rows.page - 1 })}
              aria-label="上一页"
            >
              <ChevronLeft />
              <span>上一页</span>
            </button>
            {rows.pages.map((page) => (
              <button
                key={page}
                data-page={page}
                aria-current={page === rows.page ? "page" : undefined}
                aria-label={`第 ${page} 页`}
                onClick={() => update({ page })}
              >
                {page}
              </button>
            ))}
            <button
              disabled={rows.page === rows.totalPages}
              onClick={() => update({ page: rows.page + 1 })}
              aria-label="下一页"
            >
              <span>下一页</span>
              <ChevronRight />
            </button>
          </nav>
        )}
      </div>
    </section>
  );
}

function AdminRow({ admin: a }: { admin: Admin }) {
  const { lookup, open, select, setAccountPosition } = useDirectory();
  const school = lookup.get(a.schoolId ?? "");
  const status = adminState(a, school);
  const login = dateTime(a.lastLoginAt);
  const [date, clock] = login.split(" ");
  const canManage = school && !school.pausedAt && isEnabled(a);
  return (
    <tr>
      <td>
        <div className="ad-person">
          <span
            className="cx-avatar"
            data-tone={a.displayName.charCodeAt(0) % 4}
            aria-hidden
          >
            {Array.from(a.displayName)[0]}
          </span>
          <div className="ad-id">
            <button
              className="z-link ad-name"
              onClick={() => open({ kind: "profile", admin: a })}
            >
              {a.displayName}
            </button>
            <span className="ad-email">{a.email ?? "未设置邮箱"}</span>
          </div>
        </div>
      </td>
      <td className="ad-org">
        {school ? (
          <button
            className="z-link ad-campus"
            onClick={() => {
              select(school.id, true);
              setAccountPosition({ adminId: a.id });
            }}
          >
            <SchoolIcon />
            <span>{school.name}</span>
          </button>
        ) : (
          "未绑定学校"
        )}
        <span className="ad-mini-login">
          {a.lastLoginAt ? "登录 " : ""}
          {login}
        </span>
      </td>
      <td className="ad-badge">
        <span className="z-status ad-flag" data-label={status}>
          {status}
        </span>
      </td>
      <td className="ad-login">
        {a.lastLoginAt ? (
          <time dateTime={a.lastLoginAt}>
            {date}
            <span className="ad-clock">{clock}</span>
          </time>
        ) : (
          <span className="ad-never">{login}</span>
        )}
      </td>
      <td className="ad-password">
        {canManage ? (
          <PasswordControls admin={a} display="status" />
        ) : (
          <span className="ad-never">—</span>
        )}
      </td>
      <td>
        <div className="ad-ops">
          {school &&
            (school.pausedAt ? (
              <button
                className="z-link"
                onClick={() => open({ kind: "resume", school })}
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
            ) : (
              <>
                <PasswordControls admin={a} display="reset" />
                {!firstLogin(a) && !a.handoverFromId && (
                  <button
                    className="z-link ad-transfer"
                    onClick={() => open({ kind: "handover", admin: a })}
                  >
                    交接
                  </button>
                )}
              </>
            ))}
          <button
            className="z-icon"
            aria-label={a.displayName + "的更多操作"}
            onClick={() => open({ kind: "account", admin: a })}
          >
            <Ellipsis />
          </button>
        </div>
      </td>
    </tr>
  );
}

function remainingRows(view: HTMLDivElement) {
  const bottom = view.getBoundingClientRect().bottom + 1;
  return Array.from(view.querySelectorAll("tbody tr")).filter(
    (row) => row.getBoundingClientRect().bottom > bottom,
  );
}

function ScrollHint({
  view,
  rows,
}: {
  view: RefObject<HTMLDivElement | null>;
  rows: Results;
}) {
  const [remaining, setRemaining] = useState<number | null>(null);
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollHeight - el.clientHeight;
      setRemaining(
        max <= 1
          ? null
          : el.scrollTop >= max - 1
            ? 0
            : remainingRows(el).length,
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    const table = el.querySelector("table");
    if (table) observer.observe(table);
    el.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [rows, view]);
  function move() {
    const el = view.current;
    if (!el) return;
    const head = el.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    const next = remainingRows(el)[0];
    const offset = next
      ? next.getBoundingClientRect().top - el.getBoundingClientRect().top - head
      : 0;
    el.scrollTo({
      top: remaining
        ? el.scrollTop + (offset > 1 ? offset : el.clientHeight - head)
        : 0,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  if (remaining === null) return null;
  return (
    <button className="z-link ad-see" onClick={move}>
      {remaining ? (
        <>
          <ArrowDown />
          <span>
            <span className="ad-prefix">本页</span>还有 {remaining} 位
          </span>
        </>
      ) : (
        <>
          <ArrowUp />
          回到顶部
        </>
      )}
    </button>
  );
}
