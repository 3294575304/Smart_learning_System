"use client";

import { Plus } from "lucide-react";

export const studentJoinClassroomEvent = "student:join-classroom";

export function StudentJoinClassroomButton({
  card = false,
}: {
  card?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(studentJoinClassroomEvent))}
      className={
        card
          ? "group flex h-full min-h-[212px] w-full flex-col items-center justify-center gap-2.5 rounded-[18px] border border-dashed border-slate-300/90 bg-white/85 p-5 text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-150 hover:-translate-y-0.5 hover:border-sky-400 hover:bg-white hover:shadow-[0_4px_12px_rgba(15,23,42,0.05),0_12px_24px_-14px_rgba(2,132,199,0.2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
          : "inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
      }
    >
      {card ? (
        <>
          <span
            aria-hidden="true"
            className="flex size-10 items-center justify-center rounded-full bg-sky-50 text-sky-600 transition group-hover:scale-105 group-hover:bg-sky-100 group-hover:text-sky-700"
          >
            <Plus className="size-5" />
          </span>
          <span className="text-sm font-bold text-slate-800 group-hover:text-sky-700">
            加入新班级
          </span>
          <span className="text-xs text-slate-400">
            输入教师邀请码即可加入课程
          </span>
        </>
      ) : (
        <>
          <Plus aria-hidden="true" className="size-3.5 text-sky-600" />
          加入班级
        </>
      )}
    </button>
  );
}
