"use client";

import { Check, ChevronDown } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";

export interface SystemSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  disabled?: boolean;
}

export function SystemSelect({
  ariaLabel,
  prefixLabel,
  name,
  options,
  value,
  onChange,
  disabled = false,
  placeholder = "请选择",
  className,
}: {
  ariaLabel: string;
  prefixLabel?: string;
  name?: string;
  options: SystemSelectOption[];
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const active = options.find((opt) => opt.value === value) ?? null;

  return (
    <div ref={rootRef} className={`relative inline-block ${className ?? ""}`}>
      {name ? (
        <select
          aria-hidden="true"
          className="sr-only"
          disabled={disabled}
          name={name}
          onChange={(event) => onChange(event.target.value)}
          tabIndex={-1}
          value={value}
        >
          {options.map((opt) => (
            <option key={opt.value} disabled={opt.disabled} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      ) : null}
      <button
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        className="inline-flex h-9 max-w-full min-w-44 items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white px-3 text-left text-xs font-semibold text-slate-900 shadow-xs transition hover:border-sky-300 hover:bg-sky-50/40 focus-visible:outline-2 focus-visible:outline-sky-500 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        type="button"
      >
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          {prefixLabel ? (
            <span className="shrink-0 font-medium text-slate-400">
              {prefixLabel}
            </span>
          ) : null}
          <span className="truncate">
            {active ? active.label : placeholder}
          </span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`size-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open ? (
        <div
          aria-label={ariaLabel}
          className="absolute left-0 z-40 mt-1.5 max-h-72 min-w-full w-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
          role="listbox"
        >
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                aria-selected={selected}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left transition ${
                  selected
                    ? "bg-[#f0f9ff] text-[#0369a1]"
                    : "text-slate-700 hover:bg-slate-50 hover:text-slate-950"
                } disabled:cursor-not-allowed disabled:opacity-50`}
                disabled={opt.disabled}
                onClick={() => {
                  setOpen(false);
                  if (opt.value !== value) onChange(opt.value);
                }}
                role="option"
                type="button"
              >
                <div className="min-w-0">
                  <div
                    className={`truncate text-xs ${
                      selected ? "font-bold" : "font-medium"
                    }`}
                  >
                    {opt.label}
                  </div>
                  {opt.sublabel ? (
                    <div className="mt-0.5 truncate text-[11px] text-slate-500">
                      {opt.sublabel}
                    </div>
                  ) : null}
                </div>
                {selected ? (
                  <Check
                    aria-hidden="true"
                    className="size-4 shrink-0 text-[#0369a1]"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
