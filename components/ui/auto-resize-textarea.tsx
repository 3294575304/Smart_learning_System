"use client";

import { useEffect, useRef, type ComponentPropsWithoutRef } from "react";

export function AutoResizeTextarea({
  value,
  className = "",
  minRows = 3,
  ...props
}: ComponentPropsWithoutRef<"textarea"> & {
  minRows?: number;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      {...props}
      className={`resize-y overflow-y-hidden ${className}`}
      ref={ref}
      rows={minRows}
      value={value}
    />
  );
}
