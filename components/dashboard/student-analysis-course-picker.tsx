"use client";

import { Check, ChevronDown, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent,
} from "react";
import { formatStudentTerm } from "@/services/courses/active-enrollment";
import {
  searchStudentEnrollments,
  studentEnrollmentStatus,
  type StudentEnrollmentContext,
} from "@/services/courses/student-enrollment";

export function StudentAnalysisCoursePicker({
  contexts,
  selectedId,
  averagesByClassroom,
  compact = false,
}: {
  contexts: StudentEnrollmentContext[];
  selectedId: string;
  averagesByClassroom?: Record<string, number | null>;
  compact?: boolean;
}) {
  const id = useId();
  const router = useRouter();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(-1);
  const [pending, startNavigation] = useTransition();
  const [nextLabel, setNextLabel] = useOptimistic("");

  const selected = contexts.find(
    ({ classroom }) => classroom.id === selectedId,
  );
  const options = searchStudentEnrollments(contexts, query);
  const activeOptions = options.filter(
    (item) =>
      !studentEnrollmentStatus(item.course.status, item.classroom.status)
        .readOnly,
  );
  const endedOptions = options.filter(
    (item) =>
      studentEnrollmentStatus(item.course.status, item.classroom.status)
        .readOnly,
  );
  const orderedOptions = [...activeOptions, ...endedOptions];
  const optionId = (index: number) => `${id}-option-${index}`;

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery("");
        setCursor(-1);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  function close() {
    setOpen(false);
    setQuery("");
    setCursor(-1);
  }

  function analyticsHref(item: StudentEnrollmentContext) {
    const params = new URLSearchParams({
      courseId: item.course.id,
      classroomId: item.classroom.id,
      view: "single",
    });
    if (typeof window !== "undefined") {
      const chart = new URLSearchParams(window.location.search).get("chart");
      if (chart) params.set("chart", chart);
    }
    return `/student/analytics?${params.toString()}`;
  }

  function prefetch(item: StudentEnrollmentContext) {
    if (item.classroom.id !== selectedId) router.prefetch(analyticsHref(item));
  }

  function toggleOpen() {
    if (pending) return;
    const next = !open;
    setOpen(next);
    if (next) {
      const candidate = contexts.find(
        ({ classroom }) => classroom.id !== selectedId,
      );
      if (candidate) prefetch(candidate);
      requestAnimationFrame(() => inputRef.current?.focus());
    } else {
      close();
    }
  }

  function choose(item: StudentEnrollmentContext) {
    close();
    if (item.classroom.id === selectedId) return;
    startNavigation(() => {
      setNextLabel(`${item.course.name} · ${item.classroom.name}`);
      router.push(analyticsHref(item), { scroll: false });
    });
  }

  function handleKeys(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || pending) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!orderedOptions.length) return;
      const index =
        cursor === -1
          ? event.key === "ArrowDown"
            ? 0
            : orderedOptions.length - 1
          : Math.min(
              orderedOptions.length - 1,
              Math.max(0, cursor + (event.key === "ArrowDown" ? 1 : -1)),
            );
      setCursor(index);
      prefetch(orderedOptions[index]);
      requestAnimationFrame(() =>
        document
          .getElementById(optionId(index))
          ?.scrollIntoView({ block: "nearest" }),
      );
    } else if (event.key === "Enter" && orderedOptions.length) {
      event.preventDefault();
      choose(orderedOptions[cursor] ?? orderedOptions[0]);
    }
  }

  const renderGroup = (
    title: string,
    groupItems: StudentEnrollmentContext[],
    offset: number,
  ) => {
    if (!groupItems.length) return null;
    return (
      <div>
        <p className="px-2.5 pt-2 pb-1 text-[11px] font-bold tracking-wide text-slate-400">
          {title}（{groupItems.length}）
        </p>
        {groupItems.map((item, i) => {
          const globalIndex = offset + i;
          const isSelected = item.classroom.id === selectedId;
          const avg = averagesByClassroom?.[item.classroom.id];
          const status = studentEnrollmentStatus(
            item.course.status,
            item.classroom.status,
          );
          return (
            <button
              key={item.classroom.id}
              id={optionId(globalIndex)}
              type="button"
              role="option"
              aria-selected={isSelected}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") prefetch(item);
              }}
              onClick={() => choose(item)}
              className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                isSelected
                  ? "bg-sky-50"
                  : cursor === globalIndex
                    ? "bg-slate-100"
                    : "hover:bg-slate-50"
              }`}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-bold text-slate-900">
                  {item.course.name}
                </p>
                <p className="mt-0.5 truncate text-[11.5px] text-slate-500">
                  {item.classroom.name}
                  {status.readOnly
                    ? ` · ${formatStudentTerm(item.course.term)}`
                    : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {typeof avg === "number" ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                      avg >= 88
                        ? "bg-emerald-50 text-emerald-700"
                        : avg >= 80
                          ? "bg-sky-50 text-sky-700"
                          : "bg-amber-50 text-amber-700"
                    }`}
                  >
                    {avg}
                  </span>
                ) : null}
                {isSelected && (
                  <Check
                    className="size-3.5 text-sky-700"
                    aria-hidden="true"
                  />
                )}
              </div>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div ref={wrapRef} className="relative min-w-0" aria-busy={pending}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-options` : undefined}
        onClick={toggleOpen}
        disabled={pending}
        className={`inline-flex max-w-full items-center gap-2 rounded-xl border border-sky-200 bg-sky-50/90 px-3.5 text-[13.5px] font-bold text-sky-800 transition hover:border-sky-300 hover:bg-sky-100/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${
          compact ? "h-9" : "h-10"
        }`}
      >
        <Search
          className="size-3.5 shrink-0 text-sky-600"
          aria-hidden="true"
        />
        <span className="truncate">
          {selected ? selected.course.name : "选择课程"}
        </span>
        {selected ? (
          <span className="hidden shrink-0 text-xs font-medium text-sky-700/80 sm:inline">
            · {selected.classroom.name}
          </span>
        ) : null}
        <ChevronDown
          aria-hidden="true"
          className={`size-3.5 shrink-0 text-sky-600 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div className="absolute top-full left-0 z-40 mt-2 w-[360px] max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-3 shadow-xl shadow-slate-900/10">
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-400"
            />
            <input
              ref={inputRef}
              id={id}
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={open}
              aria-controls={`${id}-options`}
              aria-activedescendant={
                orderedOptions[cursor] ? optionId(cursor) : undefined
              }
              autoComplete="off"
              maxLength={80}
              placeholder={`搜索课程或班级（共 ${contexts.length} 门）…`}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setCursor(-1);
              }}
              onKeyDown={handleKeys}
              className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pr-3 pl-8.5 text-xs text-slate-800 outline-none focus:border-sky-300 focus:bg-white"
            />
          </div>

          <div
            id={`${id}-options`}
            role="listbox"
            aria-label="可选课程和教学班"
            className="mt-2 max-h-72 overflow-y-auto overscroll-contain pr-0.5"
          >
            {renderGroup("本学期在读", activeOptions, 0)}
            {renderGroup("往期已结课", endedOptions, activeOptions.length)}
            {!orderedOptions.length && (
              <p
                role="status"
                className="py-6 text-center text-xs text-slate-500"
              >
                没有匹配的教学班，请换个关键词
              </p>
            )}
          </div>
        </div>
      )}

      {pending && (
        <span role="status" className="ml-2 text-xs text-sky-700">
          {nextLabel ? `正在切换至 ${nextLabel}…` : "正在切换…"}
        </span>
      )}
    </div>
  );
}
