"use client";

import { useMemo, useState } from "react";
import {
  Building2,
  Check,
  FileSpreadsheet,
  Plus,
  Search,
  Sparkles,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
import { TieredAccountProvisioning } from "./tiered-account-provisioning";

interface CollegeItem {
  id: string;
  name: string;
  managerIds: string[];
}

interface WorkspaceItem {
  id: string;
  name: string;
  collegeId: string;
  collegeName: string;
}

interface SummaryItem {
  id: string;
  version: string;
  managers: string[];
  plan: string;
  total: number;
}

interface TeacherItem {
  id: string;
  name: string;
}

interface Props {
  colleges: CollegeItem[];
  workspaces: WorkspaceItem[];
  summaries: SummaryItem[];
  teachers: TeacherItem[];
  staffIds: string[];
  selectedWorkspaceId: string;
  currentExpires: string;
  busy: boolean;
  onSelectWorkspace: (workspaceId: string) => Promise<void>;
  onCreateMajor: (payload: {
    collegeId: string;
    name: string;
    template: "blank" | "computer" | "security";
  }) => Promise<boolean>;
  onSaveManagers: (payload: {
    workspaceId: string;
    userIds: string[];
    expires?: string;
    reason: string;
  }) => Promise<boolean>;
  onProvisioned: () => void;
}

const btnCls =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 disabled:cursor-not-allowed disabled:opacity-40";
const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-40";
const inputCls =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100";

export function CollegeOrgAuthHub({
  colleges,
  workspaces,
  summaries,
  teachers,
  staffIds,
  selectedWorkspaceId,
  currentExpires,
  busy,
  onSelectWorkspace,
  onCreateMajor,
  onSaveManagers,
  onProvisioned,
}: Props) {
  const [hubTab, setHubTab] = useState<"majors" | "staff">("majors");
  const defaultCollege = colleges[0];

  // 1. 新建本院专业弹窗（默认空白初始方案，不强制套用他专业模板）
  const [createOpen, setCreateOpen] = useState(false);
  const [createCollegeId, setCreateCollegeId] = useState(
    defaultCollege?.id ?? "",
  );
  const [majorName, setMajorName] = useState("");
  const [templateChoice, setTemplateChoice] = useState<
    "blank" | "computer" | "security"
  >("blank");

  // 2. 右侧搜索选人授权抽屉
  const [drawerWs, setDrawerWs] = useState<WorkspaceItem | null>(null);
  const [drawerSelectedIds, setDrawerSelectedIds] = useState<string[]>([]);
  const [drawerExpires, setDrawerExpires] = useState("");
  const [drawerQuery, setDrawerQuery] = useState("");

  // 3. 教师库搜索 + 建号/批量导入弹窗
  const [staffQuery, setStaffQuery] = useState("");
  const [provisionModal, setProvisionModal] = useState<
    null | "major_admin" | "batch"
  >(null);

  const teacherNameMap = useMemo(
    () => new Map(teachers.map((t) => [t.id, t.name])),
    [teachers],
  );

  // 按专业去重汇总卡片数据
  const majorCards = useMemo(() => {
    return workspaces.map((ws) => {
      const matched = summaries.find((s) => s.id === ws.id);
      const managerIds = matched?.managers ?? [];
      return {
        ws,
        version: matched?.version ?? "2026版",
        courseCount: matched?.total ?? 0,
        managerIds,
        managerNames: managerIds
          .map((id) => teacherNameMap.get(id) ?? id)
          .filter(Boolean),
      };
    });
  }, [workspaces, summaries, teacherNameMap]);

  // 本院教师库（自动归集本院教师）
  const collegeAdminIds = useMemo(
    () => new Set(colleges.flatMap((c) => c.managerIds)),
    [colleges],
  );

  const collegeTeachers = useMemo(() => {
    const idSet = new Set([
      ...staffIds,
      ...majorCards.flatMap((m) => m.managerIds),
    ]);
    return teachers.filter((t) => idSet.has(t.id));
  }, [teachers, staffIds, majorCards]);

  // 抽屉内可选教师（排除院级管理员以保证审评分离；已选自动置顶）
  const drawerCandidates = useMemo(() => {
    const q = drawerQuery.trim().toLowerCase();
    const eligible = collegeTeachers.filter(
      (t) => !collegeAdminIds.has(t.id) || drawerSelectedIds.includes(t.id),
    );
    const filtered = eligible.filter(
      (t) =>
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q),
    );
    return filtered.sort(
      (a, b) =>
        Number(drawerSelectedIds.includes(b.id)) -
        Number(drawerSelectedIds.includes(a.id)),
    );
  }, [collegeTeachers, collegeAdminIds, drawerSelectedIds, drawerQuery]);

  // 教师库表格过滤
  const visibleStaff = useMemo(() => {
    const q = staffQuery.trim().toLowerCase();
    return collegeTeachers
      .filter((t) => !q || t.name.toLowerCase().includes(q))
      .map((t) => {
        const managedMajors = majorCards
          .filter((m) => m.managerIds.includes(t.id))
          .map((m) => m.ws.name);
        const isCollegeMgr = collegeAdminIds.has(t.id);
        return { ...t, managedMajors, isCollegeMgr };
      });
  }, [collegeTeachers, staffQuery, majorCards, collegeAdminIds]);

  async function openAuthDrawer(ws: WorkspaceItem, currentMgrIds: string[]) {
    setDrawerWs(ws);
    setDrawerSelectedIds(currentMgrIds);
    setDrawerQuery("");
    setDrawerExpires(ws.id === selectedWorkspaceId ? currentExpires : "");
    if (ws.id !== selectedWorkspaceId) {
      await onSelectWorkspace(ws.id);
    }
  }

  function toggleDrawerTeacher(id: string) {
    setDrawerSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function applyQuickTerm(years: number | "forever") {
    if (years === "forever") {
      setDrawerExpires("");
      return;
    }
    const now = new Date();
    const targetYear = now.getFullYear() + years;
    setDrawerExpires(`${targetYear}-08-31`);
  }

  async function handleCreateSubmit() {
    if (!majorName.trim()) return;
    const targetCollegeId = createCollegeId || defaultCollege?.id || "";
    if (!targetCollegeId) return;
    const ok = await onCreateMajor({
      collegeId: targetCollegeId,
      name: majorName.trim(),
      template: templateChoice,
    });
    if (ok) {
      setMajorName("");
      setTemplateChoice("blank");
      setCreateOpen(false);
    }
  }

  async function handleSaveDrawerAuth() {
    if (!drawerWs) return;
    const ok = await onSaveManagers({
      workspaceId: drawerWs.id,
      userIds: drawerSelectedIds,
      expires: drawerExpires || undefined,
      reason: `院级管理员配置「${drawerWs.name}」专业管理员授权`,
    });
    if (ok) {
      setDrawerWs(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* 顶部清爽 2 标签切换 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="本院专业与师资管理切换"
          className="inline-flex flex-wrap rounded-xl bg-slate-200/75 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={hubTab === "majors"}
            onClick={() => setHubTab("majors")}
            className={
              "inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition " +
              (hubTab === "majors"
                ? "bg-white text-sky-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900")
            }
          >
            <Building2 className="size-3.5" />
            ① 本院专业与授权（{majorCards.length} 个专业）
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={hubTab === "staff"}
            onClick={() => setHubTab("staff")}
            className={
              "inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition " +
              (hubTab === "staff"
                ? "bg-white text-sky-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900")
            }
          >
            <Users className="size-3.5" />
            ② 本院教师库与建号（{collegeTeachers.length} 人）
          </button>
        </div>

        <span className="text-xs text-slate-500">
          卡片直管专业与授权，按需弹窗建专业/建号/导入，告别大表单堆叠。
        </span>
      </div>

      {/* ==================== Tab 1：本院专业卡片看板 ==================== */}
      {hubTab === "majors" && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {majorCards.map(({ ws, version, courseCount, managerIds, managerNames }) => {
            const vacant = managerIds.length === 0;
            return (
              <div
                key={ws.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs transition hover:border-sky-300"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-extrabold text-slate-900">
                      {ws.name}
                    </h3>
                    <span
                      className={
                        "rounded-full px-2.5 py-0.5 text-[11px] font-bold " +
                        (vacant
                          ? "bg-amber-100 text-amber-800"
                          : "bg-emerald-100 text-emerald-800")
                      }
                    >
                      {vacant ? "管理员空缺" : "运行中"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {ws.collegeName} · {version}
                    {courseCount > 0 ? ` · ${courseCount} 门支撑课程` : ""}
                  </p>

                  <div
                    className={
                      "mt-3.5 rounded-xl px-3.5 py-2.5 text-xs " +
                      (vacant
                        ? "border border-amber-200 bg-amber-50/70 text-amber-800"
                        : "border border-slate-100 bg-slate-50/80 text-slate-700")
                    }
                  >
                    <div className="text-[11px] text-slate-500">
                      当前专业管理员
                    </div>
                    <div className="mt-0.5 font-bold">
                      {vacant
                        ? "尚未指派专业管理员"
                        : managerNames.join("、")}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void openAuthDrawer(ws, managerIds)}
                  className={primaryBtn + " w-full"}
                >
                  {vacant ? "立即检索指派管理员 →" : "搜索配置管理员授权 →"}
                </button>
              </div>
            );
          })}

          {/* 虚线新建专业卡片 */}
          {colleges.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setCreateCollegeId(defaultCollege?.id ?? "");
                setMajorName("");
                setTemplateChoice("blank");
                setCreateOpen(true);
              }}
              className="flex min-h-[196px] flex-col items-center justify-center gap-2.5 rounded-2xl border-[1.5px] border-dashed border-sky-300 bg-gradient-to-b from-sky-50/70 to-white p-5 text-center transition hover:border-sky-500 hover:bg-sky-50"
            >
              <span className="flex size-11 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
                <Plus className="size-6" />
              </span>
              <div>
                <div className="text-sm font-extrabold text-sky-800">
                  新建本院专业
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  默认空白方案（支持上传本专业 PDF/Word AI 解析），也可选用参考模板
                </p>
              </div>
            </button>
          )}
        </div>
      )}

      {/* ==================== Tab 2：本院教师库与建号 ==================== */}
      {hubTab === "staff" && (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-bold text-slate-900">
                {defaultCollege?.name ?? "本院"} · 本院教师名录（
                {collegeTeachers.length} 人）
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                新建或批量导入的教师自动归属本院，可立即在「① 本院专业与授权」中被搜索指派。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-3 size-3.5 text-slate-400" />
                <input
                  type="text"
                  value={staffQuery}
                  onChange={(e) => setStaffQuery(e.target.value)}
                  placeholder="搜索本院教师姓名…"
                  className="w-48 rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pr-3 pl-8 text-xs text-slate-800 outline-none focus:border-sky-500 focus:bg-white"
                />
              </div>
              <button
                type="button"
                className={btnCls}
                onClick={() => setProvisionModal("batch")}
              >
                <FileSpreadsheet className="size-3.5 text-sky-700" />
                Excel 批量导入教师
              </button>
              <button
                type="button"
                className={primaryBtn}
                onClick={() => setProvisionModal("major_admin")}
              >
                <UserPlus className="size-3.5" />
                新建单个账号
              </button>
            </div>
          </div>

          {visibleStaff.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-8 text-center text-xs text-slate-500">
              {staffQuery
                ? "未找到匹配的本院教师"
                : "本院暂无教师记录，请点击右上角「新建单个账号」或「Excel 批量导入教师」。"}
            </p>
          ) : (
            <div className="max-h-[460px] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-y border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">教师姓名</th>
                    <th className="px-3 py-2.5 font-semibold">当前评价角色</th>
                    <th className="px-3 py-2.5 text-right font-semibold">
                      账号状态
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleStaff.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/60">
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-sky-100 text-[11px] font-extrabold text-sky-800">
                            {t.name.slice(0, 1)}
                          </span>
                          <span className="font-bold text-slate-900">
                            {t.name}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          {t.isCollegeMgr && (
                            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                              院级管理员
                            </span>
                          )}
                          {t.managedMajors.map((mName) => (
                            <span
                              key={mName}
                              className="rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700"
                            >
                              {mName} · 专业管理员
                            </span>
                          ))}
                          {!t.isCollegeMgr && t.managedMajors.length === 0 && (
                            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                              本院教师
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                          正常在职
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ==================== 弹窗 1：新建本院专业（默认空白，可选模板） ==================== */}
      <AdminModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="新建本院专业"
        description={
          colleges.length === 1
            ? `所属学院已自动锁定为「${defaultCollege?.name}」`
            : "选择所属学院并填写新专业名称"
        }
        size="lg"
        footer={
          <>
            <button
              type="button"
              className={btnCls}
              onClick={() => setCreateOpen(false)}
            >
              取消
            </button>
            <button
              type="button"
              disabled={busy || !majorName.trim()}
              className={primaryBtn}
              onClick={() => void handleCreateSubmit()}
            >
              <Plus className="size-3.5" />
              确认建立专业
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {colleges.length > 1 && (
            <label className="block text-xs font-bold text-slate-700">
              所属学院
              <select
                className={inputCls + " mt-1.5"}
                value={createCollegeId}
                onChange={(e) => setCreateCollegeId(e.target.value)}
              >
                {colleges.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="block text-xs font-bold text-slate-700">
            专业名称
            <input
              type="text"
              className={inputCls + " mt-1.5"}
              placeholder="例如：人工智能、数据科学与大数据技术、物联网工程"
              value={majorName}
              onChange={(e) => setMajorName(e.target.value)}
            />
          </label>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">
                初始培养方案方式（选填参考模板，默认空白自传）
              </span>
            </div>

            {/* 默认推荐：空白初始方案 */}
            <button
              type="button"
              onClick={() => setTemplateChoice("blank")}
              className={
                "flex w-full items-start justify-between gap-3 rounded-xl border-[1.5px] p-3.5 text-left transition " +
                (templateChoice === "blank"
                  ? "border-sky-600 bg-sky-50/70"
                  : "border-slate-200 bg-white hover:border-sky-300")
              }
            >
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="size-3.5 text-sky-700" />
                  <span className="text-xs font-extrabold text-slate-900">
                    空白初始方案（稍后上传本专业培养方案 PDF / Word）
                  </span>
                  <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                    默认推荐
                  </span>
                </div>
                <p className="mt-1 text-[11.5px] text-slate-500">
                  无需套用其他专业模板；创建后由专业管理员在「毕业要求达成度评价」上传本专业真实培养方案自动解析生成指标点。
                </p>
              </div>
              {templateChoice === "blank" && (
                <Check className="mt-0.5 size-4 shrink-0 text-sky-700" />
              )}
            </button>

            {/* 可选参考模板 */}
            <div className="grid gap-2.5 sm:grid-cols-2">
              {(
                [
                  [
                    "computer",
                    "参考模板：计算机科学与技术 · 2026版",
                    "11 项毕业要求 · 31 个指标点 · 55 门课",
                  ],
                  [
                    "security",
                    "参考模板：信息安全 · 2026版",
                    "11 项毕业要求 · 31 个指标点 · 54 门课",
                  ],
                ] as const
              ).map(([key, title, desc]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTemplateChoice(key)}
                  className={
                    "flex items-start justify-between gap-2 rounded-xl border-[1.5px] p-3 text-left transition " +
                    (templateChoice === key
                      ? "border-sky-600 bg-sky-50/70"
                      : "border-slate-200 bg-white hover:border-sky-300")
                  }
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      {title}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {desc}
                    </div>
                  </div>
                  {templateChoice === key && (
                    <Check className="mt-0.5 size-4 shrink-0 text-sky-700" />
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      </AdminModal>

      {/* ==================== 弹窗 2：单条建号 / Excel 批量导入 ==================== */}
      <AdminModal
        open={provisionModal !== null}
        onClose={() => setProvisionModal(null)}
        title={
          provisionModal === "batch"
            ? "Excel / CSV 批量导入本院教师"
            : "本院账号创建中心"
        }
        description="新创建或导入的账号自动归属本院，并生成一次性初始密码回执"
        size="xl"
      >
        {provisionModal && (
          <TieredAccountProvisioning
            key={provisionModal}
            mode="college"
            initialSubTab={provisionModal}
            colleges={colleges.map((c) => ({ id: c.id, name: c.name }))}
            workspaces={workspaces.map((w) => ({
              id: w.id,
              name: w.name,
              collegeId: w.collegeId,
            }))}
            onProvisioned={onProvisioned}
          />
        )}
      </AdminModal>

      {/* ==================== 右侧抽屉：多教师搜索配置授权 ==================== */}
      {drawerWs && (
        <div
          className="fixed inset-0 z-[80] flex justify-end bg-slate-900/35 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerWs(null);
          }}
        >
          <div className="flex h-full w-full max-w-md flex-col bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  配置专业管理员 · {drawerWs.name}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  已选教师自动置顶，支持按姓名快速检索（已自动排除院级管理员以保证审评分离）。
                </p>
              </div>
              <button
                type="button"
                aria-label="关闭抽屉"
                onClick={() => setDrawerWs(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-3.5 relative">
              <Search className="pointer-events-none absolute top-2.5 left-3 size-3.5 text-slate-400" />
              <input
                type="text"
                value={drawerQuery}
                onChange={(e) => setDrawerQuery(e.target.value)}
                placeholder="输入本院教师姓名搜索（已选自动置顶）…"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pr-3 pl-8 text-xs text-slate-800 outline-none focus:border-sky-500 focus:bg-white"
              />
            </div>

            <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto pr-1">
              {drawerCandidates.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                  {drawerQuery
                    ? "未搜索到匹配的本院教师"
                    : "本院暂无可指派教师，请先点击下方「立即新建账号」。"}
                </div>
              ) : (
                drawerCandidates.map((t) => {
                  const checked = drawerSelectedIds.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => toggleDrawerTeacher(t.id)}
                      className={
                        "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs transition " +
                        (checked
                          ? "border-sky-600 bg-sky-50/70 text-sky-900"
                          : "border-slate-200/80 bg-white text-slate-700 hover:border-sky-300 hover:bg-slate-50")
                      }
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className={
                            "flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold " +
                            (checked
                              ? "bg-sky-700 text-white"
                              : "bg-slate-100 text-slate-600")
                          }
                        >
                          {t.name.slice(0, 1)}
                        </span>
                        <span className="font-bold">{t.name}</span>
                      </div>
                      {checked ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10.5px] font-bold text-sky-800">
                          <Check className="size-3" />
                          已选
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          点击选择
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-700">授权有效期至</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyQuickTerm(1)}
                    className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-sky-300 hover:text-sky-700"
                  >
                    1 年
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickTerm(2)}
                    className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-sky-300 hover:text-sky-700"
                  >
                    2 年
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickTerm("forever")}
                    className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-sky-300 hover:text-sky-700"
                  >
                    长期
                  </button>
                </div>
              </div>
              <input
                type="date"
                value={drawerExpires}
                onChange={(e) => setDrawerExpires(e.target.value)}
                className={inputCls}
              />

              <div className="flex items-center justify-between text-[11.5px] text-slate-500">
                <span>没找到目标教师？</span>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerWs(null);
                    setProvisionModal("major_admin");
                  }}
                  className="font-semibold text-sky-700 hover:underline"
                >
                  ＋ 立即新建账号
                </button>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveDrawerAuth()}
                className={primaryBtn + " w-full py-2.5"}
              >
                保存专业授权（已选 {drawerSelectedIds.length} 人）
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
