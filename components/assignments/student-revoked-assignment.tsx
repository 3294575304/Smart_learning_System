import { readHomeReturn } from "@/services/student-experience/home-navigation";
import { StudentBackLink } from "@/components/dashboard/student-back-link";
import { StudentHomeBack } from "@/components/dashboard/student-home-back";

export function StudentRevokedAssignment({
  backHref,
  returnTo,
}: {
  backHref: string;
  returnTo?: unknown;
}) {
  return (
    <section className="space-y-3 rounded-xl border bg-white p-5 sm:p-6">
      <header className="flex items-start justify-between gap-3">
        <h1 className="text-xl font-semibold">作业已撤销</h1>
        {readHomeReturn(returnTo) ? (
          <StudentHomeBack returnTo={returnTo} />
        ) : (
          <StudentBackLink href={backHref}>返回作业列表</StudentBackLink>
        )}
      </header>
      <p className="text-sm text-slate-700">
        这份作业无需提交，也不会计为缺交。
      </p>
    </section>
  );
}
