"use client";

import { ShieldCheck } from "lucide-react";
import React, { useEffect, useState } from "react";
import { AdminModal } from "@/components/ui/admin-modal";
import type {
  SchoolCollegeOverview,
  SchoolMajorOverview,
  TeacherRef,
} from "@/services/accreditation/school-overview-types";

async function postAccreditationAction(
  body: Record<string, unknown>,
): Promise<{ ok: boolean; error?: string }> {
  const response = await fetch("/api/accreditation", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json()) as {
    success?: boolean;
    error?: string;
  };
  if (!response.ok || !payload.success) {
    return { ok: false, error: payload.error || "操作失败，请重试" };
  }
  return { ok: true };
}

export type GrantTarget =
  | { kind: "college"; college: SchoolCollegeOverview }
  | { kind: "major"; major: SchoolMajorOverview };

export function GovernanceGrantModal({
  target,
  teachers,
  onClose,
  onSuccess,
}: {
  target: GrantTarget | null;
  teachers: TeacherRef[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expires, setExpires] = useState("");
  const [reason, setReason] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!target) return;
    if (target.kind === "college") {
      setSelectedIds(target.college.managerIds);
      setExpires(target.college.expires);
    } else {
      setSelectedIds(target.major.managerIds);
      setExpires(target.major.expires);
    }
    setReason("");
    setSearch("");
    setError("");
  }, [target]);

  if (!target) return null;

  const filteredTeachers = teachers.filter((t) =>
    `${t.name} ${t.username}`.toLowerCase().includes(search.trim().toLowerCase()),
  );

  function toggleTeacher(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!target || busy) return;
    if (!reason.trim()) {
      setError("请填写授权或应急接管原因（将写入审计追溯记录）。");
      return;
    }
    setBusy(true);
    setError("");
    const body =
      target.kind === "college"
        ? {
            action: "collegeManagers",
            collegeId: target.college.id,
            managerIds: selectedIds,
            ...(expires ? { expires } : {}),
            reason: reason.trim(),
          }
        : {
            action: "managers",
            workspaceId: target.major.id,
            revision: target.major.revision,
            userIds: selectedIds,
            ...(expires ? { expires } : {}),
            reason: reason.trim(),
          };
    const res = await postAccreditationAction(body);
    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? "授权保存失败");
      return;
    }
    onSuccess(
      target.kind === "college"
        ? `已更新「${target.college.name}」院级管理员授权并写入审计日志。`
        : `已更新「${target.major.name}」专业管理员应急授权并写入审计日志。`,
    );
    onClose();
  }

  return (
    <AdminModal
      open
      onClose={onClose}
      busy={busy}
      size="md"
      badge={
        <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold text-sky-800">
          <ShieldCheck aria-hidden="true" className="size-3" />
          分级授权管理
        </span>
      }
      title={
        target.kind === "college"
          ? `院级管理员授权 · ${target.college.name}`
          : `专业管理员应急授权 · ${target.major.name}`
      }
      description="支持教师兼任管理员角色，通过身份切换进入管理端；留空有效期表示长期有效。"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error && (
          <p
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {error}
          </p>
        )}

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-semibold text-slate-700">
              选择兼任教师（已选 {selectedIds.length} 人）
            </label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="按姓名/账号筛选"
              className="h-7 w-40 rounded-lg border border-slate-200 px-2.5 text-xs focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div className="max-h-44 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/50">
            {filteredTeachers.length === 0 ? (
              <p className="p-3 text-center text-xs text-slate-400">
                暂无匹配教师
              </p>
            ) : (
              filteredTeachers.map((teacher) => {
                const checked = selectedIds.includes(teacher.id);
                return (
                  <label
                    key={teacher.id}
                    className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-sky-50/60"
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTeacher(teacher.id)}
                        className="size-3.5 rounded border-slate-300 text-sky-700"
                      />
                      <span className="font-semibold text-slate-800">
                        {teacher.name}
                      </span>
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {teacher.username}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700">
            授权有效期截止（可选）
          </label>
          <input
            type="date"
            value={expires}
            onChange={(e) => setExpires(e.target.value)}
            className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs text-slate-800 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700">
            操作原因 / 授权依据（必填）
          </label>
          <textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="例如：2026 级培养方案评价周期正式授权 / 应急接管续期"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-9 items-center rounded-xl bg-sky-700 px-4 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
          >
            {busy ? "正在保存…" : "确认授权"}
          </button>
        </div>
      </form>
    </AdminModal>
  );
}

export function CreateCollegeModal({
  open,
  teachers,
  onClose,
  onSuccess,
}: {
  open: boolean;
  teachers: TeacherRef[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [name, setName] = useState("");
  const [managerIds, setManagerIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setName("");
    setManagerIds([]);
    setError("");
  }, [open]);

  if (!open) return null;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError("请输入学院名称。");
      return;
    }
    setBusy(true);
    setError("");
    const res = await postAccreditationAction({
      action: "college",
      name: name.trim(),
      managerIds,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? "新建学院失败");
      return;
    }
    onSuccess(`已新建学院「${name.trim()}」。`);
    onClose();
  }

  return (
    <AdminModal
      open={open}
      onClose={onClose}
      busy={busy}
      size="md"
      title="新建学院"
      description="创建本校二级学院建制，并可同步指定初始院级管理员。"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </p>
        )}
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700">
            学院名称
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：计算机学院"
            className="h-9 w-full rounded-xl border border-slate-200 px-3 text-sm focus:border-sky-500 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700">
            初始院级管理员（可选，创建后也可随时授权）
          </label>
          <div className="max-h-36 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/50">
            {teachers.slice(0, 40).map((t) => (
              <label
                key={t.id}
                className="flex cursor-pointer items-center gap-2 px-3 py-2 text-xs hover:bg-sky-50/60"
              >
                <input
                  type="checkbox"
                  checked={managerIds.includes(t.id)}
                  onChange={() =>
                    setManagerIds((prev) =>
                      prev.includes(t.id)
                        ? prev.filter((x) => x !== t.id)
                        : [...prev, t.id],
                    )
                  }
                />
                <span className="font-medium text-slate-800">{t.name}</span>
                <span className="ml-auto font-mono text-[11px] text-slate-400">
                  {t.username}
                </span>
              </label>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-9 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={busy}
            className="h-9 rounded-xl bg-sky-700 px-4 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
          >
            {busy ? "正在创建…" : "创建学院"}
          </button>
        </div>
      </form>
    </AdminModal>
  );
}

export function CreateMajorModal({
  open,
  colleges,
  defaultCollegeId,
  onClose,
  onSuccess,
}: {
  open: boolean;
  colleges: SchoolCollegeOverview[];
  defaultCollegeId?: string;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [collegeId, setCollegeId] = useState("");
  const [name, setName] = useState("");
  const [template, setTemplate] = useState<"" | "computer" | "security">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setCollegeId(defaultCollegeId || colleges[0]?.id || "");
    setName("");
    setTemplate("");
    setError("");
  }, [open, defaultCollegeId, colleges]);

  if (!open) return null;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!collegeId) {
      setError("请先选择所属学院。");
      return;
    }
    if (!name.trim()) {
      setError("请输入专业名称。");
      return;
    }
    setBusy(true);
    setError("");
    const res = await postAccreditationAction({
      action: "workspace",
      collegeId,
      name: name.trim(),
      ...(template ? { template } : {}),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? "新建专业失败");
      return;
    }
    onSuccess(`已新建专业「${name.trim()}」并初始化 2026 级评价实例。`);
    onClose();
  }

  return (
    <AdminModal
      open={open}
      onClose={onClose}
      busy={busy}
      size="md"
      title="新建专业"
      description="在所属学院下新建专业，并自动初始化 2026 级培养方案模板。"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </p>
        )}
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700">
            所属学院
          </label>
          <select
            value={collegeId}
            onChange={(e) => setCollegeId(e.target.value)}
            className="h-9 w-full rounded-xl border border-slate-200 px-3 text-sm"
          >
            {colleges.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700">
            专业名称
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：计算机科学与技术 / 信息安全"
            className="h-9 w-full rounded-xl border border-slate-200 px-3 text-sm focus:border-sky-500 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700">
            初始 2026 版培养方案模板
          </label>
          <select
            value={template}
            onChange={(e) =>
              setTemplate(e.target.value as "" | "computer" | "security")
            }
            className="h-9 w-full rounded-xl border border-slate-200 px-3 text-sm"
          >
            <option value="">按专业名自动匹配</option>
            <option value="computer">
              2026 版 · 计算机科学与技术（11 GR / 31 指标点 / 114 支撑）
            </option>
            <option value="security">
              2026 版 · 信息安全（11 GR / 31 指标点 / 110 支撑）
            </option>
          </select>
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-9 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={busy}
            className="h-9 rounded-xl bg-sky-700 px-4 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
          >
            {busy ? "正在创建…" : "创建专业"}
          </button>
        </div>
      </form>
    </AdminModal>
  );
}
