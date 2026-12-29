"use client";

import { useState, type ChangeEvent } from "react";
import {
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  KeyRound,
  ShieldPlus,
  Upload,
  UserPlus,
  Users,
} from "lucide-react";

interface CollegeOption {
  id: string;
  name: string;
}

interface WorkspaceOption {
  id: string;
  name: string;
  collegeId: string;
}

interface CredentialResult {
  userId: string;
  username: string;
  displayName: string;
  teacherNo: string | null;
  tempPassword: string;
  roleLabel: string;
  collegeName: string;
  workspaceName?: string;
}

interface BatchImportResult {
  collegeName: string;
  created: CredentialResult[];
  skipped: Array<{
    row: number;
    username: string;
    displayName: string;
    reason: string;
  }>;
}

const fieldCls =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100";
const btnCls =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-40";
const primaryCls =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-40";

function downloadCsv(fileName: string, rows: string[][]) {
  const csv = rows
    .map((r) => r.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(","))
    .join("\r\n");
  const url = URL.createObjectURL(
    new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function TieredAccountProvisioning({
  mode,
  colleges,
  workspaces = [],
  initialSubTab,
  onProvisioned,
}: {
  mode: "school" | "college";
  colleges: CollegeOption[];
  workspaces?: WorkspaceOption[];
  initialSubTab?: "college_admin" | "major_admin" | "teacher" | "batch";
  onProvisioned?: () => void;
}) {
  const [subTab, setSubTab] = useState<
    "college_admin" | "major_admin" | "teacher" | "batch"
  >(initialSubTab ?? (mode === "school" ? "college_admin" : "major_admin"));
  const [collegeId, setCollegeId] = useState(colleges[0]?.id ?? "");
  const filteredWorkspaces = workspaces.filter((w) => w.collegeId === collegeId);
  const [workspaceId, setWorkspaceId] = useState(filteredWorkspaces[0]?.id ?? "");

  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [teacherNo, setTeacherNo] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lastCredential, setLastCredential] = useState<CredentialResult | null>(
    null,
  );
  const [copied, setCopied] = useState(false);
  const [batchResult, setBatchResult] = useState<BatchImportResult | null>(null);

  const effectiveCollegeId = collegeId || colleges[0]?.id || "";
  const effectiveWorkspaceId =
    filteredWorkspaces.some((w) => w.id === workspaceId)
      ? workspaceId
      : (filteredWorkspaces[0]?.id ?? "");

  async function handleCreateSingle() {
    setError("");
    setLastCredential(null);
    setCopied(false);
    setBusy(true);
    try {
      const kind =
        subTab === "college_admin"
          ? "COLLEGE_ADMIN"
          : subTab === "major_admin"
            ? "MAJOR_ADMIN"
            : "COLLEGE_TEACHER";
      const res = await fetch("/api/accreditation/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          collegeId: effectiveCollegeId,
          workspaceId: kind === "MAJOR_ADMIN" ? effectiveWorkspaceId : undefined,
          username,
          displayName,
          teacherNo: teacherNo || undefined,
          email: email || undefined,
          reason:
            kind === "COLLEGE_ADMIN"
              ? "校级管理员创建独立院级管理员"
              : kind === "MAJOR_ADMIN"
                ? "分级创建独立专业管理员"
                : "分级创建本院教师账号",
        }),
      });
      const json = (await res.json()) as {
        success: boolean;
        error?: string;
        data?: CredentialResult;
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || "创建失败");
      }
      setLastCredential(json.data);
      setUsername("");
      setDisplayName("");
      setTeacherNo("");
      setEmail("");
      onProvisioned?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "创建失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  async function handleBatchFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !effectiveCollegeId) return;
    setError("");
    setBatchResult(null);
    setBusy(true);
    try {
      const form = new FormData();
      form.append("collegeId", effectiveCollegeId);
      form.append("file", file);
      const res = await fetch("/api/accreditation/accounts/import", {
        method: "POST",
        body: form,
      });
      const json = (await res.json()) as {
        success: boolean;
        error?: string;
        data?: BatchImportResult;
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || "批量导入失败");
      }
      setBatchResult(json.data);
      if (json.data.created.length > 0) {
        onProvisioned?.();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "批量导入失败");
    } finally {
      setBusy(false);
    }
  }

  if (colleges.length === 0) return null;

  return (
    <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <ShieldPlus className="size-4 text-sky-700" />
            {mode === "school"
              ? "分级账号直建与批量导入中心（校级）"
              : "本院分级建号与批量导入中心"}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {mode === "school"
              ? "校级管理员可直接创建独立院级管理员、本院教师或批量导入指定学院教师，系统自动生成随机初始密码并强制首次登录修改。"
              : "严格锁定本院权限边界：可直接为本院专业创建独立专业管理员，或单条/批量导入本院教师（自动归属本院并同步课程号边界）。"}
          </p>
        </div>

        <div className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
          {mode === "school" && (
            <button
              type="button"
              onClick={() => {
                setSubTab("college_admin");
                setError("");
              }}
              className={
                "rounded-lg px-3 py-1.5 text-xs font-bold transition " +
                (subTab === "college_admin"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900")
              }
            >
              新建院级管理员
            </button>
          )}
          {workspaces.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSubTab("major_admin");
                setError("");
              }}
              className={
                "rounded-lg px-3 py-1.5 text-xs font-bold transition " +
                (subTab === "major_admin"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900")
              }
            >
              新建专业管理员
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setSubTab("teacher");
              setError("");
            }}
            className={
              "rounded-lg px-3 py-1.5 text-xs font-bold transition " +
              (subTab === "teacher"
                ? "bg-white text-sky-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900")
            }
          >
            新建本院教师
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab("batch");
              setError("");
            }}
            className={
              "rounded-lg px-3 py-1.5 text-xs font-bold transition " +
              (subTab === "batch"
                ? "bg-white text-sky-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900")
            }
          >
            Excel 批量导入教师
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      {/* 单条创建表单 */}
      {subTab !== "batch" ? (
        <div className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                所属学院（强制边界）
              </label>
              <select
                value={effectiveCollegeId}
                onChange={(e) => setCollegeId(e.target.value)}
                disabled={colleges.length <= 1}
                className={fieldCls}
              >
                {colleges.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {subTab === "major_admin" && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  授权负责专业
                </label>
                <select
                  value={effectiveWorkspaceId}
                  onChange={(e) => setWorkspaceId(e.target.value)}
                  className={fieldCls}
                >
                  {filteredWorkspaces.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                登录账号（自动大写唯一）
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={
                  subTab === "college_admin"
                    ? "如：CS_COLLEGE_ADMIN"
                    : subTab === "major_admin"
                      ? "如：SE_MAJOR_ADMIN2"
                      : "如：T2026015"
                }
                className={fieldCls}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                姓名 / 岗位名称
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={
                  subTab === "college_admin"
                    ? "如：计算机学院管理员"
                    : subTab === "major_admin"
                      ? "如：软件工程专业管理员"
                      : "如：王老师"
                }
                className={fieldCls}
              />
            </div>

            {subTab === "teacher" && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    工号（选填）
                  </label>
                  <input
                    type="text"
                    value={teacherNo}
                    onChange={(e) => setTeacherNo(e.target.value)}
                    placeholder="如：2026015"
                    className={fieldCls}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    邮箱（选填）
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="可选填学校邮箱"
                    className={fieldCls}
                  />
                </div>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[11px] text-slate-500">
              {subTab === "teacher"
                ? "创建后将自动归属所选学院、加入院级教师库，并通过 /login 登录（首次登录强制修改初始密码）。"
                : "创建后将自动授予对应管理权限，并通过 /admin-login 管理员端登录（首次登录强制修改初始密码）。"}
            </span>
            <button
              type="button"
              disabled={
                busy ||
                !effectiveCollegeId ||
                !username.trim() ||
                !displayName.trim() ||
                (subTab === "major_admin" && !effectiveWorkspaceId)
              }
              onClick={() => void handleCreateSingle()}
              className={primaryCls}
            >
              <UserPlus className="size-3.5" />
              {busy
                ? "正在创建…"
                : subTab === "college_admin"
                  ? "一键创建独立院级管理员"
                  : subTab === "major_admin"
                    ? "一键创建独立专业管理员"
                    : "一键创建本院教师"}
            </button>
          </div>

          {/* 一次性初始密码凭证展示卡 */}
          {lastCredential && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 text-xs text-emerald-950">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold">
                  <KeyRound className="size-4 text-emerald-700" />
                  已成功创建{lastCredential.roleLabel}：{lastCredential.displayName}（
                  {lastCredential.collegeName}
                  {lastCredential.workspaceName
                    ? ` / ${lastCredential.workspaceName}`
                    : ""}
                  ）
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const text = `账号：${lastCredential.username}\n初始密码：${lastCredential.tempPassword}\n所属：${lastCredential.collegeName}${lastCredential.workspaceName ? " / " + lastCredential.workspaceName : ""}\n登录入口：${lastCredential.roleLabel === "本院教师" ? "/login" : "/admin-login"}`;
                    try {
                      await navigator.clipboard.writeText(text);
                      setCopied(true);
                      setError("");
                      setTimeout(() => setCopied(false), 2000);
                    } catch {
                      setError("浏览器未允许复制，请选中下方账号和初始密码手动复制。");
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                >
                  {copied ? (
                    <>
                      <Check className="size-3" /> 已复制凭证
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" /> 复制账号与初始密码
                    </>
                  )}
                </button>
              </div>
              <p className="mt-2">本人修改密码前，校级管理员可在「全校师生名录」查看或重置初始密码。</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                <div className="rounded-lg bg-white/90 px-3 py-2">
                  <span className="text-slate-500">登录账号：</span>
                  <strong className="font-mono text-slate-900">
                    {lastCredential.username}
                  </strong>
                </div>
                <div className="rounded-lg bg-white/90 px-3 py-2">
                  <span className="text-slate-500">一次性初始密码：</span>
                  <strong className="font-mono text-emerald-800">
                    {lastCredential.tempPassword}
                  </strong>
                </div>
                <div className="rounded-lg bg-white/90 px-3 py-2">
                  <span className="text-slate-500">登录入口：</span>
                  <strong className="font-mono text-sky-800">
                    {lastCredential.roleLabel === "本院教师"
                      ? "/login"
                      : "/admin-login"}
                  </strong>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Excel / CSV 批量导入本院教师 */
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="w-full sm:w-64">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                导入目标学院
              </label>
              <select
                value={effectiveCollegeId}
                onChange={(e) => setCollegeId(e.target.value)}
                disabled={colleges.length <= 1}
                className={fieldCls}
              >
                {colleges.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadCsv("本院教师批量导入模板.csv", [
                    ["账号", "姓名", "工号", "邮箱"],
                    ["T2026101", "张明", "2026101", "zhangming@example.edu.cn"],
                    ["T2026102", "李华", "2026102", ""],
                  ])
                }
                className={btnCls}
              >
                <Download className="size-3.5" />
                下载 CSV 导入模板
              </button>
              <label
                className={
                  primaryCls +
                  " cursor-pointer " +
                  (busy ? "pointer-events-none opacity-50" : "")
                }
              >
                <Upload className="size-3.5" />
                {busy ? "正在批量导入…" : "上传 Excel / CSV 并批量建号"}
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  hidden
                  disabled={busy}
                  onChange={(e) => void handleBatchFileChange(e)}
                />
              </label>
            </div>
          </div>

          <div className="rounded-xl border border-dashed border-sky-200 bg-sky-50/40 p-4 text-xs text-slate-600">
            <div className="flex items-center gap-2 font-bold text-slate-800">
              <FileSpreadsheet className="size-4 text-sky-700" />
              批量导入规则（支持 .xlsx / .xls / .csv，单次最多 500 人）
            </div>
            <p className="mt-1">
              表头须包含「账号」「姓名」（可选「工号」「邮箱」）。导入的教师将自动锁定归属至所选学院并同步加入院级教师库，重复账号自动跳过并生成明细报告。
            </p>
          </div>

          {batchResult && (
            <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-bold text-emerald-900">
                  <Users className="size-4 text-emerald-700" />
                  导入完成（{batchResult.collegeName}）：成功创建{" "}
                  <strong>{batchResult.created.length}</strong> 名教师，跳过{" "}
                  <strong>{batchResult.skipped.length}</strong> 条
                </span>
                {batchResult.created.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsv(
                        `${batchResult.collegeName}-新导入教师初始密码凭证.csv`,
                        [
                          ["所属学院", "登录账号", "姓名", "工号", "一次性初始密码", "登录入口"],
                          ...batchResult.created.map((c) => [
                            c.collegeName,
                            c.username,
                            c.displayName,
                            c.teacherNo ?? "",
                            c.tempPassword,
                            "/login",
                          ]),
                        ],
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 font-bold text-white hover:bg-emerald-800"
                  >
                    <Download className="size-3.5" />
                    导出初始密码分发单 (CSV)
                  </button>
                )}
              </div>
              {batchResult.skipped.length > 0 && (
                <div className="max-h-28 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50/80 p-2.5 text-[11px] text-amber-900">
                  {batchResult.skipped.map((s) => (
                    <div key={`${s.row}-${s.username}`}>
                      第 {s.row} 行（{s.username || "空账号"} / {s.displayName || "空姓名"}）：
                      {s.reason}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
