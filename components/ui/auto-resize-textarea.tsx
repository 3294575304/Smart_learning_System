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
    let width = element.clientWidth;
    function fit(textarea: HTMLTextAreaElement) {
      if (!textarea.clientWidth) return;
      textarea.style.height = "auto";
      const borderHeight = textarea.offsetHeight - textarea.clientHeight;
      textarea.style.height = `${textarea.scrollHeight + borderHeight}px`;
    }

    fit(element);
    const observer = new ResizeObserver(() => {
      const nextWidth = element.clientWidth;
      if (nextWidth === width) return;
      width = nextWidth;
      fit(element);
    });
    observer.observe(element);
    return () => observer.disconnect();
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
