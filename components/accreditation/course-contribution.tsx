"use client";
import { useEffect, useState, useCallback } from "react";
import { adminConfirm, adminPrompt } from "@/components/ui/admin-dialog";
import type { readCourseContributions } from "@/services/accreditation/service";
type Item = Awaited<
  ReturnType<typeof readCourseContributions>
>["items"][number];
export function CourseContribution({ courseId }: { courseId: string }) {
  const [notice, setNotice] = useState("");
  const [items, setItems] = useState<Item[]>([]),
    [error, setError] = useState(""),
    [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/teacher/courses/${courseId}/accreditation`, {
        cache: "no-store",
      });
      const b = await r.json();
      if (!r.ok || !b.success) throw Error(b.error || "读取失败");
      setItems(b.data.items);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "读取失败");
    } finally {
      setLoaded(true);
    }
  }, [courseId]);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-4">
        <h2 className="text-base font-semibold text-slate-900">
          课程目标结果报送
        </h2>
        <p className="mt-1 text-sm leading-6 text-slate-500">
          正式课程目标结果按专业已配置的关联自动汇总。需要补录时，在这里提交本课程结果给专业管理员。
        </p>
      </div>
      {notice && (
        <p role="status" className="mb-3 text-sm text-emerald-700">
          {notice}
        </p>
      )}
      {error ? (
        <p role="alert" className="text-sm text-rose-700">
          {error}{" "}
          <button onClick={() => void load()} className="underline">
            重试
          </button>
        </p>
      ) : !loaded ? (
        <p className="text-sm text-slate-500">正在读取报送任务…</p>
      ) : !items.length ? (
        <p className="text-sm text-slate-500">
          当前没有需要补录的专业评价任务。专业管理员关联本课程后，报送任务会显示在这里。
        </p>
      ) : (
        items.map((item) => (
          <Result
            key={
              item.workspaceId +
              item.cycleId +
              item.targetCourse +
              item.revision
            }
            item={item}
            courseId={courseId}
            reload={async () => {
              setNotice("已报送专业管理员");
              await load();
            }}
          />
        ))
      )}
    </section>
  );
}
function Result({
  item,
  courseId,
  reload,
}: {
  item: Item;
  courseId: string;
  reload: () => Promise<void>;
}) {
  const [scores, setScores] = useState(item.scores),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  async function submit(taskId?: string) {
    const feedback = taskId
      ? await adminPrompt({
          title: "填写改进反馈与证据",
          label: "改进措施落实情况与佐证说明",
          inputType: "textarea",
          placeholder: "请填写改进完成情况及对应证明材料说明…",
          confirmLabel: "提交反馈",
        })
      : null;
    if (taskId && !feedback) return;
    if (
      !taskId &&
      item.submitted &&
      !(await adminConfirm({
        title: "替换已报送结果",
        message: "确认替换本课程本批次已报送的结果？",
        confirmLabel: "确认替换",
        tone: "warning",
      }))
    )
      return;
    setBusy(true);
    try {
      const r = await fetch(`/api/teacher/courses/${courseId}/accreditation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: taskId ? "feedback" : "manual",
          taskId,
          workspaceId: item.workspaceId,
          revision: item.revision,
          cycleId: item.cycleId,
          targetCourse: item.targetCourse,
          scores,
          reason: feedback || reason,
        }),
      });
      const b = await r.json();
      if (!r.ok || !b.success) throw Error(b.error);
      await reload();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "提交失败");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-4 rounded-lg border border-slate-200 p-4">
      <h3 className="text-sm font-semibold">
        {item.workspaceName} · {item.cycleName} · {item.targetCourse}
      </h3>
      <p className="mt-2 text-sm text-slate-500">
        {item.locked
          ? item.phase || "已冻结"
          : item.automatic
            ? "自动汇总正式结果"
            : item.submitted
              ? "已报送"
              : "待填报"}
      </p>
      {item.problems.map((p) => (
        <p key={p} className="mt-2 text-sm text-amber-700">
          {p}
        </p>
      ))}
      {!item.goals.length ? (
        <p className="mt-2 text-sm text-amber-700">
          课程目标尚未配置，请联系专业管理员。
        </p>
      ) : (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {item.goals.map((g) => (
              <label
                key={g.id}
                className="flex items-center justify-between gap-3 text-sm"
              >
                {g.id} · {g.name}
                <input
                  aria-label={g.id + "达成度"}
                  type="number"
                  min="0"
                  max="1"
                  step="0.001"
                  disabled={item.locked || item.automatic}
                  className="w-28 rounded-lg border border-slate-200 px-3 py-2"
                  value={scores[g.id] ?? ""}
                  onChange={(e) =>
                    setScores({
                      ...scores,
                      [g.id]:
                        e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                />
              </label>
            ))}
          </div>
          {!item.locked && !item.automatic && (
            <>
              <textarea
                aria-label="填报依据"
                className="mt-4 w-full rounded-lg border border-slate-200 p-3 text-sm"
                placeholder="填写数据来源或补录依据"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <button
                className="mt-3 rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-800 disabled:opacity-40"
                disabled={
                  busy ||
                  !reason.trim() ||
                  !item.goals.every((g) => typeof scores[g.id] === "number")
                }
                onClick={() => void submit()}
              >
                {busy ? "正在报送…" : "报送专业管理员"}
              </button>
            </>
          )}
          <p>
            专业复核 · {item.status} {item.review}
          </p>
          {item.tasks.map((t) => (
            <div className="my-2 rounded-lg bg-sky-50 p-3" key={t.id}>
              {t.description} · 截止 {t.due}{" "}
              {t.done ? (
                "已验收"
              ) : (
                <button
                  className="text-sky-700"
                  disabled={busy}
                  onClick={() => void submit(t.id)}
                >
                  {t.feedback ? "更新反馈" : "提交改进反馈"}
                </button>
              )}
            </div>
          ))}
          {item.automatic && (
            <p className="mt-3 text-sm text-slate-500">
              无需重复填写，成绩发布后自动更新；需要补录时由专业管理员调整汇总来源。
            </p>
          )}
        </>
      )}
      {notice && (
        <p role="status" className="mt-3 text-sm text-sky-700">
          {notice}{" "}
          <button
            className="underline"
            onClick={() => window.location.reload()}
          >
            刷新任务
          </button>
        </p>
      )}
    </div>
  );
}
