import { StudentHomeBack } from "@/components/dashboard/student-home-back";

export default function StudentNotFound() {
  return (
    <section className="border-border bg-card rounded-xl border p-6 sm:p-8">
      <header className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-slate-500">404</p>
        <StudentHomeBack />
      </header>
      <h1 className="mt-2 text-2xl font-semibold text-slate-950">
        找不到这条记录
      </h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        链接可能已失效，或者这条记录不属于当前账号。为保护隐私，系统不会区分「不存在」和「无权查看」。
      </p>
    </section>
  );
}
