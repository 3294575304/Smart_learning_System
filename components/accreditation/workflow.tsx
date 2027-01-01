"use client";
import { CollegeFiveOverview } from "./college-five-overview";
import { Coordination } from "./coordination";
import { MajorOverview } from "./major-overview";
import { approvalFlow } from "@/services/accreditation/approval-flow";
import { CollegeReviewInbox, collegeTasks } from "./college-review-inbox";
import type { readAccreditation } from "@/services/accreditation/service";
type Data = Awaited<ReturnType<typeof readAccreditation>>;
type Props = {
  data: Data;
  tab: string;
  save: (input: Record<string, unknown>) => Promise<boolean>;
  open: (
    tab: string,
    id?: string,
    cycle?: string,
    extraParams?: Record<string, string | undefined>,
  ) => void;
  busy: boolean;
  readOnly?: boolean;
};
const card =
  "rounded-xl border border-slate-200 bg-white p-5 text-sm shadow-sm";
const btn =
  "rounded-lg border border-slate-200 px-3 py-2 text-sm text-sky-700 hover:bg-sky-50 disabled:opacity-40";
const line =
  "flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 py-3 last:border-none";
export function Workflow({
  data,
  tab,
  open,
  busy,
  readOnly,
  save,
}: Props) {
  const w = data.workspace;
  if (!w) return null;
  const s = w.state,
    c = s.cycles.find((x) => x.id === w.cycleId)!;
  const flow = approvalFlow(s,c,w.report,w.statuses,w.sourceProblems);
  const admin = data.user.role === "ADMIN";
  const college = data.workspaces.find((x) => x.id === w.id)?.collegeId;
  const names = (id: string) =>
    data.teachers.find((t) => t.id === id)?.name ?? "未分配";
  if (tab === "home") {
    if (!admin && !w.collegeManager) {
      return <MajorOverview state={s} cycle={c} report={w.report} published={flow.published}
        historical={flow.historical} open={open} />;
    }
    if (!admin) {
      return (
        <CollegeFiveOverview
          data={data}
          collegeId={college}
          cycleName={c.name}
          onOpen={(id,batch,step,returned)=>open("approval",id,batch,{step:String(step),...(returned?{review:"corrections"}:{})})}
          onPlan={(id,batch)=>open("plan",id,batch,{view:"detail"})}
          onManagers={()=>open("permissions")}
        >
          <CollegeReviewInbox
            tasks={collegeTasks(data, college)}
            open={open}
            crossCount={data.inbox.length}
            crossInbox={<Coordination data={data} tab="home" busy={busy} readOnly={readOnly} save={save} onlySection="inbox" />}
          />
        </CollegeFiveOverview>
      );
    }
    return null;
  }
  if (tab === "permissions") {
    if (!admin && w.collegeManager) return null;
    return (
      <section className={card}>
        <strong>{s.name} · 教师分工</strong>
        {[...new Set(s.courses.map((t) => t.teacherId).filter(Boolean))].map(
          (id) => (
            <p className={line} key={id}>
              {names(id)} ·{" "}
              {s.courses
                .filter((t) => t.teacherId === id)
                .map((t) => t.name)
                .join("、")}
            </p>
          ),
        )}
        <button className={btn + " mt-3"} onClick={() => open("plan")}>
          配置课程与教师
        </button>
      </section>
    );
  }
  return null;
}
