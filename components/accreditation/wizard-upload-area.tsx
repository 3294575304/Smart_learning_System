"use client";

import { useState, type ReactNode } from "react";
import { FileUp, RefreshCw, UploadCloud } from "lucide-react";

export const wizardPrimaryButton =
  "inline-flex items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-indigo-600 to-sky-600 px-5 py-2 text-xs font-bold text-white shadow-sm transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40";

type PickerProps = {
  label: string;
  className?: string;
  title: string;
  repeat: boolean;
  accept: string;
  multiple?: boolean;
  disabled: boolean;
  onFiles: (files: File[]) => void;
};

export function WizardFilePicker({
  className = wizardPrimaryButton,
  label,
  title,
  repeat,
  accept,
  multiple,
  disabled,
  onFiles,
}: PickerProps) {
  const Icon = repeat ? RefreshCw : FileUp;
  return (
    <label
      className={
        className +
        " relative focus-within:ring-2 focus-within:ring-indigo-400 focus-within:ring-offset-2" +
        (disabled ? " cursor-not-allowed opacity-40" : " cursor-pointer")
      }
      title={title}
    >
      <Icon className="size-4" aria-hidden="true" />
      {label}
      <input
        type="file"
        className="sr-only"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) onFiles(files);
        }}
      />
    </label>
  );
}

export function WizardUploadArea({
  prompt,
  dragPrompt,
  hint,
  actions,
  children,
  ...picker
}: PickerProps & {
  prompt: string;
  dragPrompt: string;
  hint?: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const [dragging, setDragging] = useState(false);
  const active = dragging && !picker.disabled;
  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        if (!picker.disabled) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        const files = Array.from(event.dataTransfer.files);
        if (!picker.disabled && files.length) picker.onFiles(files);
      }}
      className={
        "rounded-2xl border-2 border-dashed p-7 text-center transition-all duration-200 " +
        (active
          ? "scale-[1.01] border-indigo-500 bg-indigo-50/70 shadow-inner"
          : "border-sky-200 bg-gradient-to-b from-sky-50/50 to-white hover:border-indigo-300")
      }
    >
      <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-100 to-sky-100 text-indigo-700 shadow-xs">
        <UploadCloud className="size-6" aria-hidden="true" />
      </div>
      <p className="text-sm font-bold text-slate-900">
        {active ? dragPrompt : prompt}
      </p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      <div className="mt-4 flex flex-wrap justify-center gap-3">
        <WizardFilePicker {...picker} />
        {actions}
      </div>
      {children}
    </div>
  );
}
