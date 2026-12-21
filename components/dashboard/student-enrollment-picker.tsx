"use client";

import { Check, ChevronDown, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useEffect, useId, useState, useTransition } from "react";

import {
  studentEnrollmentStatus,
  type StudentEnrollmentContext,
} from "@/services/courses/student-enrollment";

export function StudentEnrollmentPicker({
  contexts,
  selectedId,
  action,
}: {
  contexts: StudentEnrollmentContext[];
  selectedId: string;
  action: "/student" | "/student/analytics";
}) {
  const [value, setValue] = useState(selectedId);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(-1);
  const router = useRouter();
  const [pending, startNavigation] = useTransition();
  const id = useId();

  useEffect(() => {
    const restore = () => {
      const classroomId = new URLSearchParams(window.location.search).get(
        "classroomId",
      );
      setValue(
        classroomId && contexts.some((x) => x.classroom.id === classroomId)
          ? classroomId
          : selectedId,
      );
    };
    restore();
    window.addEventListener("pageshow", restore);
    window.addEventListener("popstate", restore);
    return () => {
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("popstate", restore);
    };
  }, [contexts, selectedId]);

  const options = contexts.map((item) => {
    const status = studentEnrollmentStatus(
      item.course.status,
      item.classroom.status,
    );
    const sameNameCount = contexts.filter(
      (context) => context.course.name === item.course.name,
    ).length;
    const label = `${item.course.name}${sameNameCount > 1 ? ` · ${item.classroom.name}` : ""}${status.readOnly ? `（${status.label}）` : ""}`;
    const displayLabel = [
      item.course.name,
      item.classroom.name,
      item.course.term,
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      value: item.classroom.id,
      label,
      displayLabel,
      courseName: item.course.name,
      sublabel: [item.classroom.name, item.course.term]
        .filter(Boolean)
        .join(" · "),
      readOnly: status.readOnly,
      statusLabel: status.label,
      searchText:
        `${item.course.name} ${item.classroom.name} ${item.course.term ?? ""}`.toLowerCase(),
    };
  });

  const current =
    options.find((opt) => opt.value === value) ?? options[0] ?? null;
  const keyword = query.trim().toLowerCase();
  const filtered = keyword
    ? options.filter((opt) => opt.searchText.includes(keyword))
    : options;

  function openPicker() {
    if (pending) return;
    setOpen(true);
    setQuery("");
    setCursor(-1);
  }

  function closePicker() {
    setOpen(false);
    setQuery("");
    setCursor(-1);
  }

  function handleSelect(next: string) {
    closePicker();
    if (next === value) return;
    setValue(next);
    startNavigation(() => {
      router.push(`${action}?${new URLSearchParams({ classroomId: next })}`, {
        scroll: false,
      });
    });
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      closePicker();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setCursor((prev) =>
        filtered.length ? (prev + 1) % filtered.length : -1,
      );
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setCursor((prev) =>
        filtered.length ? (prev <= 0 ? filtered.length - 1 : prev - 1) : -1,
      );
      return;
    }
    if (event.key === "Enter" && open && filtered.length) {
      event.preventDefault();
      const target = filtered[cursor] ?? filtered[0];
      if (target) handleSelect(target.value);
    }
  }

  return (
    <form
      action={action}
      aria-busy={pending}
      className="flex w-full min-w-0"
      method="get"
    >
      <div className="relative w-full min-w-0">
        <select
          aria-hidden="true"
          className="sr-only"
          name="classroomId"
          onChange={(event) => handleSelect(event.target.value)}
          tabIndex={-1}
          value={value}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute inset-s-2.5 top-1/2 size-3.5 -translate-y-1/2 text-sky-700"
          />
          <input
            aria-autocomplete="list"
            aria-controls={open ? `${id}-options` : undefined}
            aria-expanded={open}
            aria-label="当前课程"
            autoComplete="off"
            className="h-8.5 w-full min-w-0 rounded-lg border border-sky-200 bg-white ps-8 pe-7 text-xs font-medium text-slate-800 transition placeholder:text-slate-400 hover:border-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
            id={id}
            maxLength={80}
            onBlur={closePicker}
            onChange={(event) => {
              setOpen(true);
              setQuery(event.target.value);
              setCursor(-1);
            }}
            onClick={openPicker}
            onFocus={openPicker}
            onKeyDown={handleKeyDown}
            placeholder="搜索课程、班级或学期"
            readOnly={pending}
            role="combobox"
            title={!open ? current?.displayLabel : undefined}
            type="text"
            value={open ? query : (current?.displayLabel ?? "")}
          />
          <ChevronDown
            aria-hidden="true"
            className={`pointer-events-none absolute inset-e-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-500 transition-transform duration-150 ${open ? "rotate-180 text-sky-700" : ""}`}
          />
        </div>

        {open ? (
          <div
            className="absolute right-0 z-40 mt-1.5 w-[272px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-sky-200 bg-white shadow-lg"
            style={{
              animation: "slFadeSlide 160ms cubic-bezier(0.22, 1, 0.36, 1) both",
            }}
          >
            <ul
              aria-label="可选课程和教学班"
              className="max-h-60 overflow-y-auto overscroll-contain p-1"
              id={`${id}-options`}
              role="listbox"
            >
              {filtered.length ? (
                filtered.map((opt, index) => {
                  const isSelected = opt.value === value;
                  return (
                    <li
                      aria-selected={isSelected}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 transition ${
                        cursor === index
                          ? "bg-sky-100"
                          : isSelected
                            ? "bg-sky-50"
                            : "hover:bg-sky-50/70"
                      }`}
                      key={opt.value}
                      onClick={() => handleSelect(opt.value)}
                      onPointerDown={(event) => event.preventDefault()}
                      role="option"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-slate-900">
                          {opt.courseName}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500">
                          {opt.sublabel}
                          {opt.readOnly ? ` · ${opt.statusLabel}` : ""}
                        </p>
                      </div>
                      {isSelected ? (
                        <Check
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-sky-700"
                        />
                      ) : null}
                    </li>
                  );
                })
              ) : (
                <li className="px-3 py-4 text-center text-xs text-slate-400">
                  未找到匹配的课程
                </li>
              )}
            </ul>
          </div>
        ) : null}
      </div>
    </form>
  );
}
