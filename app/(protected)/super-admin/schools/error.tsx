"use client";
export default function SchoolsError({ reset }: { reset: () => void }) {
  return (
    <section className="rounded-xl border bg-white p-6" role="alert">
      <h2 className="font-semibold text-slate-950">学校目录加载失败</h2>
      <p className="my-3 text-sm text-slate-600">
        请检查网络和超级管理员权限后重试。
      </p>
      <button
        className="rounded-lg bg-sky-700 px-4 py-2 text-sm text-white"
        onClick={reset}
      >
        重试
      </button>
    </section>
  );
}
