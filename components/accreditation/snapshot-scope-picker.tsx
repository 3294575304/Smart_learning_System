"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { requirementTitle } from "@/services/accreditation/requirement-comparison";
import {
  requirementNumber,
  snapshotSearchKey,
  type RequirementSummary,
  type SnapshotCourse,
} from "@/services/accreditation/course-snapshot";

type Option = {
  value: string;
  label: string;
  detail: string;
  name: string;
};

export function SnapshotScopePicker({
  requirements,
  courses,
  value,
  onChange,
}: {
  requirements?: RequirementSummary[];
  courses: (SnapshotCourse & { teacherName?: string })[];
  value: string;
  onChange: (next: string) => void;
}) {
  const subject = requirements ? "毕业要求" : "课程";
  const all = "全部" + subject;
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [active, setActive] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const title = (item: RequirementSummary) =>
    String(item.id).padStart(2, "0") + " · " + requirementTitle(item.name);
  const selected = requirements?.find((item) => String(item.id) === value);
  const label = selected ? title(selected) : value || all;
  const term = snapshotSearchKey(keyword);
  const number =
    requirements && term
      ? requirementNumber(/^\d+$/.test(term) ? "gr" + term : term)
      : undefined;
  const options: Option[] = [];
  if (open) {
    if (!term)
      options.push({
        value: "",
        label: all,
        name: all,
        detail: requirements
          ? requirements.length + " 项"
          : courses.length + " 门",
      });
    if (requirements) {
      for (const item of requirements) {
        if (
          number !== undefined
            ? number !== item.id
            : !snapshotSearchKey(item.name).includes(term)
        )
          continue;
        options.push({
          value: String(item.id),
          label: title(item),
          name: item.name,
          detail: item.pointCount + " 个指标点",
        });
      }
    } else {
      for (const row of courses) {
        if (
          term &&
          !snapshotSearchKey(row.name).includes(term) &&
          !snapshotSearchKey(row.teacherName ?? "").includes(term)
        )
          continue;
        options.push({
          value: row.name,
          label: row.name,
          name: row.name,
          detail: row.teacherName || row.course.goals.length + " 个 OBJ",
        });
      }
    }
  }
  const index = Math.min(active, options.length - 1);
  useEffect(() => {
    if (open && index >= 0)
      list.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [open, index, keyword]);
  function show() {
    setKeyword("");
    setActive(
      value
        ? requirements
          ? Number(value)
          : courses.findIndex((row) => row.name === value) + 1
        : 0,
    );
    setOpen(true);
  }
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  function choose(option: Option) {
    onChange(option.value);
    close();
  }
  return (
    <div
      className="relative w-full min-w-0 text-xs @xl:w-52"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (!open || event.key !== "Escape") return;
        event.stopPropagation();
        if (!event.nativeEvent.isComposing) {
          event.preventDefault();
          close();
        }
      }}
    >
      <button
        type="button"
        ref={trigger}
        aria-label={"按" + subject + "筛选，" + label}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listId : undefined}
        title={selected?.name ?? label}
        onClick={() => (open ? close() : show())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            show();
          }
        }}
        className={
          "inline-flex h-9 w-full items-center justify-between gap-2 rounded-xl border px-3 text-left font-semibold outline-none hover:border-sky-400 focus-visible:ring-2 focus-visible:ring-sky-300 " +
          (value || open
            ? "border-sky-300 bg-sky-50 text-sky-800"
            : "border-slate-200 bg-white text-slate-700")
        }
      >
        <span className="truncate">{label}</span>
        <ChevronDown
          aria-hidden
          className={
            "size-3.5 shrink-0 text-slate-500 " + (open ? "rotate-180" : "")
          }
        />
      </button>
      {open && (
        <div className="absolute top-full left-0 z-40 mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl @xl:w-72">
          <label className="relative mb-1 block">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400"
            />
            <input
              autoFocus
              role="combobox"
              aria-label={"搜索" + subject + "选项"}
              aria-expanded
              aria-autocomplete="list"
              aria-controls={listId}
              aria-activedescendant={
                index >= 0 ? listId + "-" + index : undefined
              }
              autoComplete="off"
              placeholder={
                requirements ? "搜索编号或毕业要求名称" : "搜索课程名称"
              }
              className="h-9 w-full rounded-lg border border-sky-300 bg-slate-50 pr-2 pl-8 text-slate-900 outline-none focus:ring-2 focus:ring-sky-100"
              value={keyword}
              onChange={(event) => {
                setKeyword(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  setActive(
                    Math.max(
                      0,
                      Math.min(
                        options.length - 1,
                        index + (event.key === "ArrowDown" ? 1 : -1),
                      ),
                    ),
                  );
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  if (options[index]) choose(options[index]);
                }
              }}
            />
          </label>
          <div
            id={listId}
            role="listbox"
            aria-label={subject + "选项"}
            ref={list}
            className="max-h-[min(15rem,32dvh)] overflow-y-auto overscroll-contain"
          >
            {options.map((option, i) => (
              <div
                key={option.value}
                id={listId + "-" + i}
                role="option"
                title={option.name}
                aria-selected={value === option.value}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(option)}
                className={
                  "flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2 py-2 hover:bg-sky-50 " +
                  (i === index ? "bg-sky-50 text-sky-800" : "text-slate-700")
                }
              >
                <span className="min-w-0 flex-1 font-medium wrap-anywhere">
                  {option.label}
                </span>
                <span className="max-w-24 truncate text-[11px] text-slate-500">
                  {option.detail}
                </span>
                <Check
                  aria-hidden
                  className={
                    "size-3.5 shrink-0 text-sky-700 " +
                    (option.value === value ? "" : "invisible")
                  }
                />
              </div>
            ))}
          </div>
          {!options.length && (
            <p role="status" className="px-2 py-4 text-center text-slate-500">
              未找到匹配的{subject}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
