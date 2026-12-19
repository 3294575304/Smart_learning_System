"use client";

import type { SchoolOption } from "@/services/schools/types";
import { FieldRequirement } from "@/components/ui/field-requirement";
import type { LucideIcon } from "lucide-react";
import { ChevronDown, Eye, EyeOff } from "lucide-react";
import { useState, useMemo } from "react";
import type { UseFormRegisterReturn } from "react-hook-form";
import { registrationOptions } from "@/services/schools/registration-directory";
import { PROVINCES } from "@/services/schools/provinces";

interface AuthFieldProps {
  className?: string;
  id: string;
  label: string;
  error?: string;
  icon: LucideIcon;
  autoComplete?: string;
  maxLength?: number;
  disabled?: boolean;
  placeholder?: string;
  type?: "email" | "password" | "text";
  registration: UseFormRegisterReturn;
}

export function AuthField({
  className,
  id,
  label,
  error,
  icon: Icon,
  autoComplete,
  maxLength,
  disabled,
  placeholder,
  type = "text",
  registration,
}: AuthFieldProps) {
  const [passwordVisible, setPasswordVisible] = useState(false);
  const isPassword = type === "password";

  return (
    <div className={className}>
      <label className="text-sm font-medium" htmlFor={id}>
        {label}
        <FieldRequirement />
      </label>
      <div className="border-input focus-within:ring-ring mt-2 flex min-h-12 items-center rounded-md border bg-white px-3 transition focus-within:ring-2">
        <Icon aria-hidden="true" className="size-5 shrink-0 text-slate-700" />
        <span
          aria-hidden="true"
          className="mx-3 h-6 border-l border-slate-200"
        />
        <input
          {...registration}
          required
          aria-describedby={error ? `${id}-error` : undefined}
          aria-invalid={Boolean(error)}
          autoComplete={autoComplete}
          maxLength={maxLength}
          disabled={disabled}
          className="min-w-0 flex-1 bg-transparent py-2 outline-none placeholder:text-slate-400"
          id={id}
          placeholder={placeholder}
          type={isPassword && passwordVisible ? "text" : type}
        />
        {isPassword ? (
          <button
            aria-label={passwordVisible ? "隐藏密码" : "显示密码"}
            aria-controls={id}
            aria-pressed={passwordVisible}
            className="ml-2 grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
            onClick={() => setPasswordVisible((visible) => !visible)}
            type="button"
          >
            {passwordVisible ? (
              <EyeOff aria-hidden="true" size={17} />
            ) : (
              <Eye aria-hidden="true" size={17} />
            )}
          </button>
        ) : null}
      </div>
      {error ? (
        <p className="text-destructive mt-1 text-sm" id={`${id}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface AuthSelectFieldProps {
  className?: string;
  id: string;
  label: string;
  error?: string;
  icon: LucideIcon;
  options: SchoolOption[];

  registration: UseFormRegisterReturn;
  onSelectSchool: (value: string) => void;
}
export function AuthSelectField({
  className,
  id,
  label,
  error,
  icon: Icon,
  options,
  registration,
  onSelectSchool,
}: AuthSelectFieldProps) {
  const [open, show] = useState(false);
  const [query, setQuery] = useState("");
  const [province, setProvince] = useState("");
  const [active, setActive] = useState(0);
  const [limit, setLimit] = useState(50);
  const all = useMemo(() => registrationOptions(options), [options]);
  const keyword = query.trim().toLowerCase();
  const matches = all.filter(
    (s) =>
      (!province || s.provinceCode === province) && s.search.includes(keyword),
  );
  function change(text: string) {
    setQuery(text);
    onSelectSchool("");
    setActive(0);
    setLimit(50);
    show(true);
  }
  function choose(s: SchoolOption) {
    setQuery(s.name);
    onSelectSchool(s.id);
    show(false);
    setActive(0);
  }
  return (
    <div
      className={className}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) show(false);
      }}
    >
      <label className="text-sm font-medium" htmlFor={id}>
        {label}
        <FieldRequirement />
      </label>
      <input type="hidden" {...registration} />
      <div className="relative flex items-center border focus-within:ring-2">
        <Icon aria-hidden className="shrink-0" />
        <input
          id={id}
          role="combobox"
          aria-required
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={id + "-list"}
          aria-activedescendant={
            open && matches[active] ? id + "-" + active : undefined
          }
          aria-invalid={!!error}
          aria-describedby={error ? id + "-error" : undefined}
          autoComplete="off"
          className="min-w-0 flex-1 outline-none"
          placeholder="搜索学校、简称或拼音首字母"
          value={query}
          onFocus={(e) => {
            show(true);
            e.target.select();
          }}
          onClick={(e) => {
            show(true);
            e.currentTarget.select();
          }}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") {
              show(false);
              return;
            }
            if (e.key === "Enter" && open) {
              e.preventDefault();
              if (matches[active]) choose(matches[active]);
              return;
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              show(true);
              const next = Math.max(
                0,
                Math.min(
                  matches.length - 1,
                  active + (e.key === "ArrowDown" ? 1 : -1),
                ),
              );
              setActive(next);
              setLimit(Math.max(limit, next + 1));
              requestAnimationFrame(() =>
                document
                  .getElementById(id + "-" + next)
                  ?.scrollIntoView({ block: "nearest" }),
              );
            }
          }}
        />
        <button
          type="button"
          aria-label="展开或收起学校列表"
          onClick={() => show(!open)}
        >
          <ChevronDown size={17} />
        </button>
        {open && (
          <div className="absolute inset-x-0 top-full z-50 mt-1 rounded-lg border bg-white p-2 shadow-lg">
            <div className="flex items-center justify-between border-b text-sm text-slate-500">
              <select
                aria-label="按省份筛选"
                className="max-w-2/3"
                value={province}
                onChange={(e) => {
                  setProvince(e.target.value);
                  change("");
                  document.getElementById(id)?.focus();
                }}
              >
                <option value="">全国</option>
                {PROVINCES.filter((p) =>
                  all.some((s) => s.provinceCode === p.code),
                ).map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </select>
              <span role="status">{matches.length} 所学校</span>
            </div>
            <ul
              key={province + query}
              tabIndex={-1}
              role="listbox"
              id={id + "-list"}
              aria-label="学校"
              className="max-h-[min(32dvh,260px)] overflow-y-auto overscroll-contain"
              onScroll={(e) => {
                const t = e.currentTarget;
                if (t.scrollTop + t.clientHeight >= t.scrollHeight - 80)
                  setLimit((l) => l + 50);
              }}
            >
              {matches.slice(0, limit).map((s, i) => (
                <li
                  role="option"
                  aria-selected={i === active}
                  id={id + "-" + i}
                  key={s.id}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(s)}
                  className={
                    "flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-3 text-sm hover:bg-slate-100 " +
                    (i === active
                      ? "bg-teal-50 text-teal-900"
                      : "text-slate-800")
                  }
                >
                  {s.name}
                  <small className="shrink-0 text-slate-500">
                    {
                      PROVINCES.find((p) => p.code === s.provinceCode)
                        ?.shortName
                    }
                  </small>
                </li>
              ))}
            </ul>
            {!matches.length && (
              <p className="p-3 text-sm">未找到学校，请更换关键词或省份</p>
            )}
          </div>
        )}
      </div>
      {error && (
        <p className="text-destructive mt-1 text-sm" id={id + "-error"}>
          {error}
        </p>
      )}
    </div>
  );
}
