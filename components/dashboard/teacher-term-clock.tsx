"use client";
import { useEffect, useState } from "react";
import { CalendarDays } from "lucide-react";
const clock = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export function teacherTerm(date: Date) {
  const china = new Date(date.getTime() + 8 * 3600000);
  const month = china.getUTCMonth() + 1;
  const start = china.getUTCFullYear() - (month < 9 ? 1 : 0);
  return (
    start +
    "–" +
    (start + 1) +
    " 学年 · 第" +
    (month >= 9 || month === 1 ? "一" : "二") +
    "学期"
  );
}
export function TeacherTermClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    let timer: number;
    function tick() {
      setNow(new Date());
      timer = window.setTimeout(tick, 60000 - (Date.now() % 60000));
    }
    tick();
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div
      className="mx-3 border-b border-slate-100 px-1 py-3"
      title="北京时间 · 按 9 月和 2 月推算学期"
    >
      <div className="text-ink-soft flex items-center gap-1.5 text-xs tabular-nums">
        <CalendarDays aria-hidden="true" className="size-3.5" />
        <time dateTime={now?.toISOString()}>
          {now ? clock.format(now) : "正在获取时间…"}
        </time>
      </div>
      <div className="text-ink mt-1.5 text-xs font-medium tabular-nums">
        {now ? teacherTerm(now) : "当前学期"}
      </div>
    </div>
  );
}
