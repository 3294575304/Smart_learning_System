export default function Loading() {
  return (
    <div role="status" className="space-y-6 motion-safe:animate-pulse">
      <span className="sr-only">正在加载课程画像</span>
      <div className="h-9 w-52 rounded-lg bg-slate-200" />
      <div className="grid gap-8 rounded-xl border border-slate-200 bg-white p-8 lg:grid-cols-2">
        <div className="m-auto aspect-square w-2/3 max-w-80 rounded-full bg-slate-100" />
        <div className="space-y-4">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="h-12 rounded-lg bg-slate-100" />
          ))}
        </div>
      </div>
    </div>
  );
}
