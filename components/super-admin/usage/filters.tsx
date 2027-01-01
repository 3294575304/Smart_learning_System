import {
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
  X,
} from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import type { UsageSchoolChoice } from "@/services/super-admin/usage-schools";
import { AdminModal } from "@/components/ui/admin-modal";
import { recentDays } from "@/services/super-admin/usage-range";
import type { UsageRange } from "@/services/super-admin/usage-range";

const normalize = (text: string) =>
  text.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
export function SchoolPicker({
  schools,
  selected,
  onChange,
}: {
  schools: UsageSchoolChoice[];
  selected?: string;
  onChange: (id?: string) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(-1);
  const [offset, setOffset] = useState(0);
  const chosen = schools.find((s) => s.id === selected);
  const list = useMemo(() => {
    const key = normalize(text);
    return schools.filter((s) => normalize(s.name + s.province).includes(key));
  }, [schools, text]);
  const items = list.slice(offset, offset + 7);
  function close() {
    setOpen(false);
    setText("");
    setOffset(0);
    setFocus(-1);
  }
  function pick(value?: string) {
    close();
    input.current?.blur();
    onChange(value);
  }
  function step(next: number) {
    setOffset(next);
    setFocus(-1);
  }
  return (
    <div
      className="u-school-picker"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          close();
          input.current?.blur();
        }
      }}
    >
      <div className="u-search">
        <Building2 size={16} aria-hidden />
        <input
          ref={input}
          role="combobox"
          aria-label="搜索学校"
          aria-expanded={open}
          aria-controls={id}
          aria-autocomplete="list"
          aria-activedescendant={
            open && focus >= 0 ? id + "-" + focus : undefined
          }
          value={open ? text : (chosen?.name ?? "全部学校")}
          placeholder="搜索校名或省份"
          autoComplete="off"
          maxLength={120}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setText(e.target.value);
            step(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (["ArrowDown", "ArrowUp"].includes(e.key)) {
              e.preventDefault();
              setOpen(true);
              if (
                e.key === "ArrowDown" &&
                focus === items.length - 1 &&
                offset + 7 < list.length
              ) {
                setOffset(offset + 7);
                setFocus(0);
              } else if (e.key === "ArrowUp" && focus === 0 && offset > 0) {
                setOffset(offset - 7);
                setFocus(6);
              } else
                setFocus(
                  Math.max(
                    -1,
                    Math.min(
                      items.length - 1,
                      focus + (e.key === "ArrowDown" ? 1 : -1),
                    ),
                  ),
                );
            } else if (e.key === "Enter" && open) {
              e.preventDefault();
              const item = items[focus < 0 ? 0 : focus];
              if (focus < 0 && !text) pick();
              else if (item) pick(item.id);
            }
          }}
        />
        <button
          type="button"
          aria-label={selected ? "清除学校筛选" : "展开学校列表"}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() =>
            selected ? pick() : open ? close() : input.current?.focus()
          }
        >
          {selected ? <X size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>
      {open && (
        <div className="u-options" onMouseDown={(e) => e.preventDefault()}>
          <div role="listbox" id={id} aria-label="选择学校">
            <button
              type="button"
              role="option"
              aria-selected={!selected}
              onClick={() => pick()}
            >
              全部学校 <span>{schools.length} 所</span>
            </button>
            {items.map((s, i) => (
              <button
                id={id + "-" + i}
                key={s.id}
                type="button"
                role="option"
                aria-selected={selected === s.id}
                data-active={focus === i}
                onClick={() => pick(s.id)}
              >
                {s.name}
                <span>
                  {s.province}
                  {s.id === selected && <Check size={14} />}
                </span>
              </button>
            ))}
          </div>
          {!items.length ? (
            <div className="usage-muted" role="status">
              没有匹配的学校
            </div>
          ) : list.length > 7 ? (
            <div className="u-split">
              <span>
                {offset + 1}–{offset + items.length} / {list.length} 所
              </span>
              <span className="u-inline">
                <button
                  type="button"
                  aria-label="上一组学校"
                  disabled={!offset}
                  onClick={() => step(offset - 7)}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  aria-label="下一组学校"
                  disabled={offset + 7 >= list.length}
                  onClick={() => step(offset + 7)}
                >
                  <ChevronRight size={16} />
                </button>
              </span>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

type Period = Pick<UsageRange, "from" | "to">;
export { recentDays } from "@/services/super-admin/usage-range";
export function DateFilter({
  today,
  value,
  onChange,
}: {
  today: string;
  value: Period;
  onChange: (range: Period) => void;
}) {
  const [draft, setDraft] = useState<Period | null>(null);
  const days = [1, 7, 14, 30];
  const preset = days.find(
    (d) => value.to === today && recentDays(today, d).from === value.from,
  );
  const valid =
    draft &&
    draft.from >= "2000-01-01" &&
    draft.to <= today &&
    draft.from <= draft.to &&
    Date.parse(draft.to) - Date.parse(draft.from) < 31 * 86400000;
  return (
    <div className="u-dates">
      <select
        className="u-select"
        aria-label="统计时间"
        value={draft ? "custom" : (preset ?? "custom")}
        onChange={(e) => {
          if (e.target.value === "custom") setDraft(value);
          else {
            setDraft(null);
            onChange(recentDays(today, Number(e.target.value)));
          }
        }}
      >
        {days.map((n) => (
          <option key={n} value={n}>
            {n === 1 ? "今天" : "近 " + n + " 天"}
          </option>
        ))}
        <option value="custom">自定义日期</option>
      </select>
      {!preset && !draft && (
        <button
          type="button"
          onClick={() => setDraft(value)}
          className="usage-link"
        >
          修改日期
        </button>
      )}
      {draft && (
        <AdminModal
          open
          title="自定义统计日期"
          description="按北京时间自然日统计，最多连续 31 天。"
          size="md"
          onClose={() => setDraft(null)}
        >
          <form
            className="usage-dashboard u-date-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) {
                onChange(draft);
                setDraft(null);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setDraft(null);
            }}
          >
            <label>
              开始日期
              <input
                type="date"
                required
                min="2000-01-01"
                max={today}
                value={draft.from}
                onChange={(e) => setDraft({ ...draft, from: e.target.value })}
              />
            </label>
            <label>
              结束日期
              <input
                type="date"
                required
                min={draft.from}
                max={today}
                value={draft.to}
                onChange={(e) => setDraft({ ...draft, to: e.target.value })}
              />
            </label>
            <div className={valid ? "usage-muted" : "u-danger"}>
              可选截至今天的连续 1–31 天
            </div>
            <div className="u-inline">
              <button
                type="button"
                className="u-btn"
                onClick={() => setDraft(null)}
              >
                取消
              </button>
              <button className="u-btn" type="submit" disabled={!valid}>
                应用日期
              </button>
            </div>
          </form>
        </AdminModal>
      )}
    </div>
  );
}
