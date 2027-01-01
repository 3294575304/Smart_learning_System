import { useState } from "react";
import type { UsageBreakdown } from "@/services/super-admin/usage-overview-types";
import { numberText as n, percent } from "./shared";

export function Trend({ data }: { data: UsageBreakdown }) {
  const [hourly, setHourly] = useState(data.daily.length === 1);
  const [marked, setMarked] = useState<number | null>(null);
  const bars = hourly
    ? data.hourly.map((r) => ({
        ...r,
        name: String(r.hour).padStart(2, "0") + ":00",
        tick: String(r.hour),
      }))
    : data.daily.map((r) => ({
        ...r,
        name: r.date.slice(5).replace("-", "/"),
        tick: r.date.slice(5).replace("-", "/"),
      }));
  const max = Math.max(...bars.map((r) => r.calls));
  const peak = bars.findIndex((b) => b.calls === max);
  const current = bars[marked ?? peak] ?? bars[peak];
  const skip = Math.ceil(bars.length / 8);
  return (
    <section className="usage-panel u-trend">
      <div className="u-split">
        <h3>AI 调用趋势</h3>
        <div className="u-segment">
          {["按日", "按小时"].map((option, i) => (
            <button
              key={option}
              type="button"
              aria-pressed={hourly === !!i}
              onClick={() => {
                setHourly(!!i);
                setMarked(null);
              }}
            >
              {option}
            </button>
          ))}
        </div>
      </div>
      {max === 0 ? (
        <div className="u-blank">本期暂无已发送的模型请求</div>
      ) : (
        <>
          <div className="u-status" aria-live="polite">
            <b>
              {marked === null ? "高峰 " : ""}
              {current.name}
            </b>
            <span>
              <i />
              {n(current.calls - current.failed)} 次返回
            </span>
            <span>
              <i />
              {n(current.failed)} 次失败
            </span>
            <span>共 {n(current.calls)} 次</span>
          </div>
          <div className="u-bars">
            {bars.map((b, i) => (
              <button
                key={i}
                type="button"
                aria-label={
                  b.name + " 发出 " + b.calls + " 次，失败 " + b.failed + " 次"
                }
                aria-pressed={marked === i}
                onClick={() => setMarked(marked === i ? null : i)}
              >
                <span className="u-stack">
                  <i style={{ height: (b.failed / max) * 100 + "%" }} />
                  <i
                    style={{ height: ((b.calls - b.failed) / max) * 100 + "%" }}
                  />
                </span>
                <span className="u-tick">{i % skip === 0 ? b.tick : ""}</span>
              </button>
            ))}
          </div>
          <div className="usage-muted">
            {hourly
              ? "按北京时间累计所选日期内同一小时的请求"
              : "按北京时间统计每天结束的请求"}
          </div>
        </>
      )}
    </section>
  );
}
export function Failures({ data }: { data: UsageBreakdown }) {
  return (
    <section className="usage-panel">
      <div className="u-split">
        <h3>失败原因</h3>
        <span className="usage-muted">共 {n(data.failed)} 次</span>
      </div>
      {data.errors.length ? (
        <div className="u-list">
          {data.errors.map((e) => (
            <div key={e.code} className="u-meter">
              <span>{e.label}</span>
              <div>
                <i style={{ width: percent(e.count, data.failed) }} />
              </div>
              <b>{n(e.count)} 次</b>
            </div>
          ))}
        </div>
      ) : (
        <div className="u-blank">
          {data.calls ? "所选范围内没有失败请求" : "本期暂无已发送的模型请求"}
        </div>
      )}
      <p className="usage-muted">
        发送前拦截 {n(data.rejected)} 次，单独统计。
      </p>
    </section>
  );
}
