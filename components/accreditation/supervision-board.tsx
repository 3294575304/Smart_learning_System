"use client";
import { EvaluationBadge } from "@/components/accreditation/evaluation-status";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Plus, RefreshCw } from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
import {
  actorRole,
  available,
  operationText,
  owner,
  roleText,
  statusText,
  supervisionSchema,
  nudgeSchema,
  type BoardData,
  type Operation,
  type SupervisionRole,
  type SupervisionTask,
} from "@/services/accreditation/supervision";
type Props = { role: SupervisionRole; workspaceId?: string; cycleId?: string };
const field =
  "min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800";
const secondary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-700 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50";
const path = "/api/accreditation/supervision";
const contextText = (t: { college: string; major: string; cycle: string }) =>
  [t.college, t.major, t.cycle].join(" / ");
const labelFor: Record<Operation, string> = {
  issue: "督办内容",
  improve: "改进要求",
  respond: "整改情况与佐证说明",
  accept: "验收意见",
  reject: "需补充的内容",
  close: "办结意见",
  assign: "分派要求",
  recheck: "复查要求",
};
type Dialog = { operation: Operation; task?: SupervisionTask };
export function SupervisionBoard(props: Props) {
  const taskId = useSearchParams().get("taskId");
  return (
    <Board
      key={JSON.stringify([
        props.role,
        props.workspaceId,
        props.cycleId,
        taskId,
      ])}
      {...props}
      focusId={taskId}
    />
  );
}
// 将请求结果绑定到专业和届次，快速切换时不能短暂展示上一届的任务。
export function useSupervisionData(scope?: Props, focusId?: string | null) {
  const params = scope ? new URLSearchParams({ role: scope.role }) : null;
  if (params && scope?.role === "major" && scope.workspaceId && scope.cycleId) {
    params.set("workspaceId", scope.workspaceId);
    params.set("cycleId", scope.cycleId);
  }
  const url = params ? path + "?" + params : "";
  const [result, setResult] = useState<{
    url: string;
    data?: BoardData;
    error?: string;
    loading: boolean;
  }>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    async function load() {
      setResult((old) => ({
        url,
        loading: true,
        data: old?.url === url ? old.data : undefined,
      }));
      try {
        const response = await fetch(url, {
          signal: controller.signal,
          cache: "no-store",
        });
        const payload = await response.json();
        if (!response.ok || !payload.success)
          throw Error(payload.error || "读取任务失败");
        if (!controller.signal.aborted)
          setResult({ url, data: payload.data, loading: false });
      } catch (err) {
        if (!controller.signal.aborted)
          setResult({
            url,
            error: err instanceof Error ? err.message : "读取失败",
            loading: false,
          });
      }
    }
    void load();
    return () => controller.abort();
  }, [url, revision, focusId]);
  const current = result?.url === url ? result : undefined;
  return {
    data: current?.data,
    error: current?.error,
    loading: !!url && (current?.loading ?? true),
    refresh: () => setRevision((n) => n + 1),
  };
}
function Board({
  role,
  workspaceId,
  cycleId,
  focusId,
}: Props & { focusId: string | null }) {
  const { data, loading, error, refresh } = useSupervisionData({
    role,
    workspaceId,
    cycleId,
  });
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<Dialog>();
  const all = data?.tasks ?? [];
  const overdue = (t: SupervisionTask) =>
    t.status !== "closed" && t.dueDate < (data?.today ?? "");
  const filters = [
    { id: "all", name: "全部", items: all },
    {
      id: "mine",
      name: "待本级处理",
      items: all.filter((t) => owner[t.status] === role),
    },
    { id: "overdue", name: "已逾期", items: all.filter(overdue) },
    {
      id: "closed",
      name: "已办结",
      items: all.filter((t) => t.status === "closed"),
    },
  ];
  const displayed = filters
    .find((f) => f.id === filter)!
    .items.filter((t) =>
      [contextText(t), t.title, t.course, ...t.history.map((h) => h.message)]
        .join(" ")
        .includes(query.trim()),
    );
  const create = role === "school" ? "issue" : "improve";
  return (
    <section
      id="supervision"
      className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-sm sm:p-5"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">督办与改进</h2>
          <p className="mt-1 text-xs text-slate-500">
            {role === "major"
              ? "按本批次反馈改进情况，由学院验收。"
              : role === "college"
                ? "汇总授权专业的督办和改进任务。文件导入的课程可直接交由专业负责人整改。"
                : "学校下发，学院分派和验收，专业反馈后由学校办结。院级自发改进由学院验收办结。"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={loading}
            className={secondary}
            onClick={refresh}
          >
            <RefreshCw size={14} />
            刷新
          </button>
          {role !== "major" && (
            <button
              type="button"
              disabled={!data?.targets.length || loading}
              className={primary}
              onClick={() => setDialog({ operation: create })}
            >
              <Plus size={15} />
              {role === "school" ? "下发督办" : "发起改进"}
            </button>
          )}
        </div>
      </header>
      {notice && (
        <p role="status" className="text-emerald-700">
          {notice}
        </p>
      )}
      {loading && <p role="status">正在读取督办任务…</p>}
      {error && (
        <div role="alert" className="text-rose-700">
          {error}{" "}
          <button type="button" className={secondary} onClick={refresh}>
            重试
          </button>
        </div>
      )}
      {data && (
        <>
          {!data.targets.length && (
            <p className="text-amber-700">
              当前范围没有可用的评价批次，请检查专业和授权。
            </p>
          )}
          {focusId && !all.some((t) => t.taskId === focusId) && (
            <p className="text-amber-700">
              当前范围未找到通知中的任务，请核对专业、批次和授权。
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {filters.map((f) => (
              <button
                type="button"
                key={f.id}
                aria-pressed={filter === f.id}
                className={filter === f.id ? primary : secondary}
                onClick={() => setFilter(f.id)}
              >
                {f.name} {f.items.length}
              </button>
            ))}
            <input
              aria-label="搜索督办任务"
              className={field + " ml-auto max-w-full"}
              placeholder="搜索专业、批次、课程或内容"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {!displayed.length && (
            <p className="rounded-xl bg-slate-50 p-5 text-center text-slate-500">
              {all.length ? "没有符合条件的任务" : "当前范围暂无督办或改进任务"}
            </p>
          )}
          <div className="max-h-[42rem] divide-y divide-slate-100 overflow-y-auto">
            {displayed.map((t) => (
              <SupervisionTaskItem
                key={t.taskId}
                task={t}
                role={role}
                focusId={focusId}
                overdue={overdue(t)}
                loading={loading}
                onAction={(operation) => setDialog({ operation, task: t })}
              />
            ))}
          </div>
          {dialog && (
            <SupervisionActionDialog
              {...dialog}
              workspaceId={workspaceId}
              cycleId={cycleId}
              data={data}
              close={() => setDialog(undefined)}
              done={(msg) => {
                setNotice(msg);
                setDialog(undefined);
                setFilter("all");
                setQuery("");
                refresh();
              }}
            />
          )}
        </>
      )}
    </section>
  );
}
export function SupervisionTaskItem({
  task: t,
  role,
  focusId,
  overdue,
  loading,
  onAction,
}: {
  task: SupervisionTask;
  role: SupervisionRole;
  focusId?: string | null;
  overdue: boolean;
  loading: boolean;
  onAction: (operation: Operation) => void;
}) {
  const focused = t.taskId === focusId;
  useEffect(() => {
    if (focused)
      document
        .getElementById("task-" + t.taskId)
        ?.scrollIntoView({ block: "center" });
  }, [focused, t.taskId]);
  return (
    <article
      id={"task-" + t.taskId}
      className={"space-y-2 p-3 " + (focused ? "bg-sky-50" : "")}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <b className="text-slate-900">{contextText(t)}</b>
        <span>{t.origin === "school" ? "校级督办" : "院级改进"}</span>
        <EvaluationBadge status={statusText[t.status]} />
        <span
          className={overdue ? "font-bold text-rose-700" : "text-slate-500"}
        >
          {overdue ? "已逾期 · " : ""}截止 {t.dueDate}
        </span>
      </div>
      <h3 className="font-bold break-words text-slate-900">
        {t.course && "《" + t.course + "》"}
        {t.title}
      </h3>
      <p className="break-words whitespace-pre-wrap">{t.history[0].message}</p>
      {t.history.length > 1 && (
        <p className="break-words whitespace-pre-wrap text-slate-600">
          {operationText[t.operation]} · {t.message}
        </p>
      )}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <details open={focused} className="min-w-0 flex-1 text-xs">
          <summary className="cursor-pointer py-2 font-semibold text-sky-700">
            处理记录（{t.history.length}）
          </summary>
          <ol className="space-y-3 border-l-2 border-sky-100 pl-3">
            {t.history.map((h, i) => (
              <li key={i}>
                <b>{operationText[h.operation]}</b> ·{" "}
                {roleText[actorRole[h.operation]]} · {h.actor} ·{" "}
                {new Date(h.at).toLocaleString("zh-CN", {
                  timeZone: "Asia/Shanghai",
                })}
                <p className="mt-1 break-words whitespace-pre-wrap">
                  {h.message}
                </p>
              </li>
            ))}
          </ol>
        </details>
        {owner[t.status] === role &&
          available[t.status].map((op, i) => (
            <button
              key={op}
              type="button"
              className={i ? secondary : primary}
              disabled={loading}
              onClick={() => onAction(op)}
            >
              {op === "accept" && t.origin === "college"
                ? "验收并办结"
                : operationText[op]}
            </button>
          ))}
      </div>
    </article>
  );
}
export function SupervisionActionDialog({
  operation,
  task,
  data,
  workspaceId,
  cycleId,
  close,
  done,
}: Dialog & {
  data: BoardData;
  workspaceId?: string;
  cycleId?: string;
  close: () => void;
  done: (msg: string) => void;
}) {
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      data.targets.findIndex(
        (t) => t.workspaceId === workspaceId && t.cycleId === cycleId,
      ),
    ),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const current = data.targets[index];
  const terminal =
    operation === "close" ||
    (operation === "accept" && task?.origin === "college");
  const title =
    terminal && operation === "accept"
      ? "验收并办结"
      : operationText[operation];
  return (
    <AdminModal
      open
      busy={busy}
      onClose={close}
      title={title}
      description={
        task
          ? contextText(task)
          : operation === "issue"
            ? "通知本学院授权期内的院级负责人。"
            : "直接通知专业负责人，无需绑定平台课程。"
      }
    >
      <form
        className="space-y-4 text-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const fields = Object.fromEntries(new FormData(e.currentTarget));
          const payload = task
            ? {
                ...fields,
                operation,
                workspaceId: task.workspaceId,
                cycleId: task.cycleId,
                taskId: task.taskId,
                version: task.version,
              }
            : {
                ...fields,
                ...(operation === "issue"
                  ? { collegeId: current.collegeId }
                  : { operation, course: fields.course || undefined }),
                workspaceId: current.workspaceId,
                cycleId: current.cycleId,
              };
          const parsed = (
            operation === "issue" ? nudgeSchema : supervisionSchema
          ).safeParse(payload);
          if (!parsed.success) {
            setError("请核对标题、截止日期与说明，文字至少输入两个字符。");
            return;
          }
          if (
            terminal &&
            !window.confirm(
              "确认将此任务办结？办结后保留处理记录，不可继续编辑。",
            )
          )
            return;
          setBusy(true);
          setError("");
          try {
            const res = await fetch(
              operation === "issue" ? "/api/admin/governance/nudge" : path,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(parsed.data),
              },
            );
            const json = await res.json();
            if (!json.success) throw Error(json.error || "提交失败");
            done(title + "成功，已通知 " + json.data.sentCount + " 位负责人。");
          } catch (err) {
            setError(err instanceof Error ? err.message : "网络异常，请重试");
            setBusy(false);
          }
        }}
      >
        {task ? (
          <div className="space-y-1 rounded-lg bg-slate-50 p-3">
            <b>{task.title}</b>
            <p className="break-words whitespace-pre-wrap">{task.message}</p>
          </div>
        ) : (
          <>
            <label className="grid gap-1">
              学院 / 专业 / 批次
              <select
                className={field}
                value={index}
                onChange={(e) => setIndex(Number(e.target.value))}
              >
                {data.targets.map((b, i) => (
                  <option key={i} value={i}>
                    {contextText(b)}
                  </option>
                ))}
              </select>
            </label>
            {operation === "improve" && (
              <label className="grid gap-1">
                关联课程
                <select key={index} name="course" className={field}>
                  <option value="">整个批次</option>
                  {current.courses.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="grid gap-1">
              任务标题
              <input
                className={field}
                name="title"
                required
                minLength={2}
                maxLength={200}
              />
            </label>
            <label className="grid gap-1">
              截止日期（北京时间）
              <input
                className={field}
                type="date"
                name="dueDate"
                required
                min={data.today}
              />
            </label>
          </>
        )}
        <label className="grid gap-1">
          {labelFor[operation]}
          <textarea
            name="message"
            className={field}
            rows={4}
            required
            minLength={2}
            maxLength={1000}
            placeholder="请填写具体说明，勿包含学生个人信息。"
          />
        </label>
        {error && (
          <p role="alert" className="text-rose-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className={secondary}
            disabled={busy}
            onClick={close}
          >
            取消
          </button>
          <button type="submit" className={primary} disabled={busy}>
            {busy ? "提交中…" : title}
          </button>
        </div>
      </form>
    </AdminModal>
  );
}
