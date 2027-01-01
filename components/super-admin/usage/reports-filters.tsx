"use client";

import { useEffect, useId, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { requestAdminApi } from "@/components/admin/request-api";
import type { ActionResult } from "@/types/action-result";
import type {
  UsageReportOption,
  UsageReportOptions,
  UsageReportSource,
} from "@/services/super-admin/usage-reports-types";

export const sources: Record<UsageReportSource, string> = {
  PLATFORM: "平台数据",
  UPLOAD: "课程上传",
  STANDALONE: "独立上传",
};

export type Choice = Pick<
  UsageReportOption,
  "id" | "name" | "code" | "schoolName"
>;
export type Filters = {
  course?: Choice;
  sender?: Choice;
  source?: UsageReportSource;
};

export function useReportData<T>(
  params: URLSearchParams | null,
  delay = 0,
  refreshKey = 0,
) {
  const search = params?.toString();
  const [retryId, setRetryId] = useState(0);
  const [last, setLast] = useState<{
    search: string;
    retryId: number;
    refreshKey: number;
    result: ActionResult<T>;
  }>();
  useEffect(() => {
    if (!search) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const result = await requestAdminApi<T>(
        "/api/super-admin/usage/reports?" + search,
        { signal: controller.signal, cache: "no-store" },
      );
      if (!controller.signal.aborted)
        setLast({ search, retryId, refreshKey, result });
    }, delay);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [search, retryId, delay, refreshKey]);
  const result =
    last &&
    last.search === search &&
    last.retryId === retryId &&
    last.refreshKey === refreshKey
      ? last.result
      : undefined;
  return {
    data: result?.success ? result.data : undefined,
    error:
      result && !result.success
        ? result.error || "报告查询失败，请重试"
        : undefined,
    retry: () => setRetryId((n) => n + 1),
  };
}

type OptionsProps = {
  field: "course" | "sender";
  selected?: Choice;
  params: URLSearchParams;
  onChoose: (item?: Choice) => void;
};

function SearchField({ field, selected, params, onChoose }: OptionsProps) {
  const label = field === "course" ? "课程" : "发起人";
  const inputId = useId(),
    listId = inputId + "-results";
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [index, setIndex] = useState(-1);
  const query = new URLSearchParams(params);
  query.delete(field + "Id");
  query.set("options", field);
  query.set("page", String(page));
  if (search.trim()) query.set("q", search.trim());
  const { data, error, retry } = useReportData<UsageReportOptions>(
    open ? query : null,
    180,
  );
  const items = data?.items ?? [];
  const display = selected
    ? [selected.name, selected.code].filter(Boolean).join(" · ")
    : "";
  function changePage(n: number) {
    setPage(n);
    setIndex(-1);
  }
  function expand() {
    if (!open) {
      setSearch("");
      changePage(1);
      setOpen(true);
    }
  }
  function choose(item?: Choice) {
    setOpen(false);
    onChoose(item);
  }
  return (
    <div
      className="ur-search"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <label htmlFor={inputId}>
        {label}
        {selected && !params.has("schoolId") && (
          <span>{selected.schoolName}</span>
        )}
      </label>
      <div className="ur-input">
        <Search size={15} aria-hidden />
        <input
          role="combobox"
          type="text"
          autoComplete="off"
          id={inputId}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={
            open && items[index] ? listId + "-" + index : undefined
          }
          maxLength={80}
          placeholder={
            field === "course" ? "搜索课程名或课程号" : "搜索姓名或工号"
          }
          value={open ? search : display}
          onFocus={expand}
          onClick={expand}
          onChange={(e) => {
            expand();
            changePage(1);
            setSearch(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              expand();
              if (items.length) {
                const next =
                  index < 0
                    ? e.key === "ArrowDown"
                      ? 0
                      : items.length - 1
                    : (index +
                        (e.key === "ArrowDown" ? 1 : -1) +
                        items.length) %
                      items.length;
                setIndex(next);
                document
                  .getElementById(listId + "-" + next)
                  ?.scrollIntoView({ block: "nearest" });
              }
            } else if (e.key === "Enter" && open) {
              e.preventDefault();
              const option = items[index] ?? (search.trim() ? items[0] : null);
              if (option) choose(option);
            }
          }}
        />
        <button
          type="button"
          aria-label={(selected ? "清除" : open ? "收起" : "展开") + label}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (selected) choose();
            else if (open) setOpen(false);
            else {
              document.getElementById(inputId)?.focus();
              expand();
            }
          }}
        >
          {selected ? <X size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>
      {open && (
        <div className="ur-popover" onMouseDown={(e) => e.preventDefault()}>
          {error ? (
            <div role="alert">
              {error}{" "}
              <button type="button" className="usage-link" onClick={retry}>
                重试
              </button>
            </div>
          ) : !data ? (
            <div role="status">正在查找{label}…</div>
          ) : (
            <div className="ur-row usage-muted">
              <span role="status">
                {data.total ? "共 " + data.total + " 项" : "没有匹配的" + label}
              </span>
              {selected && (
                <button
                  type="button"
                  className="usage-link"
                  onClick={() => choose()}
                >
                  全部{label}
                </button>
              )}
            </div>
          )}
          <div id={listId} aria-label={label + "候选项"} role="listbox">
            {items.map((item, i) => (
              <button
                key={item.id}
                id={listId + "-" + i}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={item.id === selected?.id}
                className={i === index ? "ur-active" : ""}
                onClick={() => choose(item)}
              >
                <span>
                  {item.name}
                  <small>
                    {[item.schoolName, item.code].filter(Boolean).join(" · ")}
                  </small>
                </span>
                <span>{item.count} 份</span>
              </button>
            ))}
          </div>
          {data && data.total > data.pageSize && (
            <div className="ur-row">
              <button
                className="usage-link"
                type="button"
                disabled={page === 1}
                onClick={() => changePage(page - 1)}
              >
                上一组
              </button>
              <span>
                {page} / {Math.ceil(data.total / data.pageSize)}
              </span>
              <button
                className="usage-link"
                type="button"
                disabled={page * data.pageSize >= data.total}
                onClick={() => changePage(page + 1)}
              >
                下一组
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ReportFilters({
  params,
  filters,
  onChange,
}: {
  params: URLSearchParams;
  filters: Filters;
  onChange: (next: Filters) => void;
}) {
  return (
    <div className="ur-fields">
      <SearchField
        field="course"
        params={params}
        selected={filters.course}
        onChoose={(course) => onChange({ ...filters, course })}
      />
      <SearchField
        field="sender"
        params={params}
        selected={filters.sender}
        onChoose={(sender) => onChange({ ...filters, sender })}
      />
      <label>
        数据来源
        <select
          value={filters.source ?? ""}
          onChange={(e) => {
            const source = (e.target.value || undefined) as
              UsageReportSource | undefined;
            const incompatible =
              source &&
              filters.course &&
              (source === "STANDALONE") !==
                (filters.course.id === "standalone");
            onChange({
              ...filters,
              source,
              course: incompatible ? undefined : filters.course,
            });
          }}
        >
          <option value="">全部来源</option>
          {Object.entries(sources).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
