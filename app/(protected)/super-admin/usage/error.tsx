"use client";
export default function UsageError({ reset }: { reset: () => void }) {
  return (
    <div role="alert" className="bg-card rounded-xl border p-6">
      学校统计暂时无法加载。
      <button
        type="button"
        onClick={reset}
        className="ml-3 text-sky-700 underline"
      >
        重试
      </button>
    </div>
  );
}
