import Link from "next/link";
import { notFound } from "next/navigation";
import { Role } from "@prisma/client";
import { requirePageRole } from "@/services/auth/page-authorization";
import { readAccreditation } from "@/services/accreditation/service";
import { querySchema } from "@/services/accreditation/schemas";
import { readSimulation } from "@/services/accreditation/publication-simulation";
import { AccreditationError } from "@/services/accreditation/errors";
import { SimulationCourses } from "./simulation-courses";

export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageRole(Role.TEACHER);
  const params = await searchParams;
  const input = querySchema
    .pick({ workspaceId: true, cycleId: true })
    .safeParse(params);
  if (!input.success || !input.data.workspaceId || !input.data.cycleId)
    notFound();
  const { workspaceId, cycleId } = input.data;
  const { workspace } = await readAccreditation(
    user,
    workspaceId,
    cycleId,
  ).catch((error) => {
    if (error instanceof AccreditationError) notFound();
    throw error;
  });
  if (
    !workspace?.manager ||
    workspace.id !== workspaceId ||
    workspace.cycleId !== cycleId ||
    !workspace.hasSimulation
  )
    notFound();
  const { cycle, report, statuses, generatedAt } = await readSimulation(
    workspaceId,
    cycleId,
  ).catch(() => notFound());
  const plan = cycle.plan!;
  const sections = workspace.collegeManager
    ? [
        "home",
        "approval",
        "plan",
        "overview",
        "permissions",
        "audit",
        "instances",
        "improvement",
      ]
    : [
        "home",
        "wizard",
        "plan",
        "instances",
        "courses",
        "points",
        "overview",
        "audit",
        "improvement",
      ];
  const section =
    typeof params.from === "string" && sections.includes(params.from)
      ? params.from
      : workspace.collegeManager
        ? "home"
        : "courses";
  const query = new URLSearchParams({ workspaceId, cycleId });
  if (typeof params.step === "string" && /^[1-5]$/.test(params.step))
    query.set("step", params.step);
  const link = "/teacher/accreditation/" + section + "?" + query;
  return (
    <main className="mx-auto max-w-[1380px] space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="mb-1 text-xs text-slate-500">
            {plan.name} · {plan.version}培养方案 ·{" "}
            {new Date(generatedAt).toLocaleDateString("zh-CN", {
              timeZone: "Asia/Shanghai",
            })}{" "}
            生成
          </div>
          <h1 className="text-xl font-bold text-slate-900">
            {cycle.name} · 毕业要求达成度
            <span className="ml-3 inline-flex rounded-full bg-emerald-50 px-3 py-1 align-middle text-xs text-emerald-800">
              已发布 · 模拟
            </span>
          </h1>
        </div>
        <Link
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-sky-800 hover:bg-sky-50"
          href={link}
        >
          ← 返回原批次
        </Link>
      </div>
      <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        仅供演示。课程、权重和指标点来自原批次，分值及通过状态均为模拟，不代表实际院级审批，不计入正式统计。
      </p>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">
            {report.requirements.length} 项毕业要求 · {report.points.length}{" "}
            个指标点
          </h2>
          <p className="text-sm text-slate-600">
            最低达成度{" "}
            <strong className="text-slate-900">
              {report.minimum?.toFixed(4)}
            </strong>{" "}
            · 达标阈值 {plan.threshold}
          </p>
        </div>
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          {report.requirements.map((r) => (
            <div key={r.id}>
              <div className="mb-1 flex items-center justify-between gap-1 text-xs font-medium text-slate-700">
                <span className="truncate" title={r.name}>
                  {r.name}
                </span>
                <strong className="tabular-nums">{r.value?.toFixed(4)}</strong>
              </div>
              <div className="relative h-2 rounded-full bg-slate-100">
                <div
                  className={
                    "h-full rounded-full " +
                    (r.value! >= plan.threshold ? "bg-sky-600" : "bg-amber-500")
                  }
                  style={{ width: r.value! * 100 + "%" }}
                />
                <span
                  className="absolute -top-0.5 h-3 border-l-2 border-slate-800"
                  style={{ left: plan.threshold * 100 + "%" }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>
      <SimulationCourses cycle={cycle} report={report} statuses={statuses} />
    </main>
  );
}
