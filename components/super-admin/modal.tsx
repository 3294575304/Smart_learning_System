"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { useDirectory } from "./directory-context";
export function Modal({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  const { busy, close, error } = useDirectory();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="school-desk"
      ref={ref}
      aria-labelledby="school-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="sd-dialog" aria-busy={busy}>
        <div className="z-dialog-top">
          <h2 id="school-dialog-title">{title}</h2>
          <button
            disabled={busy}
            className="z-icon"
            aria-label="关闭弹窗"
            onClick={close}
          >
            <X />
          </button>
        </div>
        <div className="sd-body" inert={busy}>
          {children}
        </div>
        {error && (
          <p className="sd-error" role="alert">
            {error}
          </p>
        )}
        <div className="sd-confirm">
          {busy ? (
            <span role="status" className="z-faint">
              正在处理，请稍候…
            </span>
          ) : (
            (actions ?? <button onClick={close}>关闭</button>)
          )}
        </div>
      </div>
    </dialog>
  );
}
export function Cancel({ label = "取消" }: { label?: string }) {
  const { close, busy } = useDirectory();
  return (
    <button type="button" onClick={close} disabled={busy}>
      {label}
    </button>
  );
}
