"use client";

import { useRef } from "react";
import {
  ArrowRightLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  CirclePause,
  Ellipsis,
  GraduationCap,
  Inbox,
  Info,
  CircleAlert,
  MapPin,
  Plus,
  Presentation,
  Search,
  ShieldCheck,
  ChevronsUpDown,
  RefreshCw,
  ListChecks,
} from "lucide-react";
import { provinceName } from "@/services/schools/provinces";
import { useDirectory } from "./directory-context";
import {
  adminState,
  chinaDate,
  dateTime,
  firstLogin,
  isEnabled,
  schoolAccounts,
  schoolState,
  type Admin,
  type School,
  type Scope,
} from "./directory-model";
import {
  Status,
  PasswordControls,
  Records,
  EmptyAccounts,
  Pager,
  Pair,
} from "./directory-shared";
import { AccountPager } from "./account-pager";

export function SchoolOverview() {
  const {
    schools,
    todo,
    filter,
    scope,
    keyword,
    expanded,
    setExpanded,
    directory,
    setSchoolPage,
    select,
    selected,
    open,
  } = useDirectory();
  const scopes: [Scope, string, number][] = [
    ["all", "全部", schools.length],
    ["pending", "待处理", todo.length],
    ["paused", "已暂停", schools.filter((s) => s.pausedAt).length],
  ];
  return (
    <div className={"cx-shell" + (expanded ? " expanded" : "")}>
      <div className="cx-handset">
        <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <ChevronsUpDown />
          {expanded ? "收起学校列表" : "切换学校 · " + schools.length}
        </button>
        <button
          className="z-link"
          onClick={() => {
            filter("pending", "");
            setExpanded(true);
          }}
        >
          <Inbox />
          待处理 {todo.length}
        </button>
      </div>
      <aside aria-label="学校目录">
        <div className="cx-tools">
          <label className="z-search">
            <Search />
            <input
              aria-label="搜索学校、地区或管理员"
              type="search"
              placeholder="学校、地区、管理员"
              maxLength={100}
              value={keyword}
              onChange={(e) => filter(scope, e.target.value)}
            />
          </label>
          <div className="sd-scope">
            {scopes.map(([id, label, n]) => (
              <button
                key={id}
                aria-pressed={scope === id}
                onClick={() => filter(id)}
              >
                {label} {n}
              </button>
            ))}
          </div>
        </div>
        <div
          className="sd-campus-list"
          key={`${scope}-${directory.page}-${keyword}`}
        >
          {directory.items.map((school, i) => (
            <button
              key={school.id}
              className="cx-school"
              aria-pressed={school.id === selected?.id}
              onClick={() => select(school.id)}
            >
              <span className="cx-monogram" aria-hidden data-tone={i % 5}>
                {Array.from(school.name)[0]}
              </span>
              <span className="cx-school-text">
                <b>{school.name}</b>
                <small className={school.pending ? "cx-alert" : ""}>
                  {provinceName(school.provinceCode)} · {school.reason}
                </small>
              </span>
              {school.id === selected?.id && <ChevronRight />}
            </button>
          ))}
          {!directory.items.length && (
            <div className="cx-nothing">
              {schools.length ? "没有符合条件的学校" : "暂无合作学校"}
              <br />
              {schools.length > 0 && (
                <button className="z-link" onClick={() => filter("all", "")}>
                  查看全部学校
                </button>
              )}
            </div>
          )}
        </div>
        <Pager {...directory} go={setSchoolPage} label="学校目录分页" />
      </aside>
      <section className="sd-focus" aria-label="学校信息">
        {selected ? (
          <Overview school={selected} key={selected.id} />
        ) : (
          <div className="z-empty">
            <h3>
              {!schools.length
                ? "尚未添加合作学校"
                : scope === "pending" && !keyword
                  ? "当前没有待处理事项"
                  : "没有匹配的学校"}
            </h3>
            {schools.length ? (
              <button onClick={() => filter("all", "")}>返回全部学校</button>
            ) : (
              <button
                className="z-primary"
                onClick={() => open({ kind: "school" })}
              >
                添加学校
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function Overview({ school: s }: { school: School }) {
  const { section, setSection, open } = useDirectory();
  const state = schoolState(s);
  const stats = [
    [
      "管理员",
      ShieldCheck,
      s.adminCount,
      () => setSection("accounts"),
      "accounts",
    ],
    [
      "教师",
      Presentation,
      s.teacherCount,
      () => open({ kind: "members", school: s, list: "teachers" }),
      "teachers",
    ],
    [
      "学生",
      GraduationCap,
      s.studentCount,
      () => open({ kind: "members", school: s, list: "students" }),
      "students",
    ],
    ["课程", BookOpen, s.courseCount, () => setSection("teaching"), "teaching"],
  ] as const;
  return (
    <>
      <div className="cx-hero">
        <div className="cx-sketch" aria-hidden />
        <Status warning={state !== "合作中"}>{state}</Status>
        <button
          aria-label="更多学校操作"
          onClick={() => open({ kind: "more", school: s })}
        >
          <Ellipsis />
          更多
        </button>
        <h2>{s.name}</h2>
        <div className="z-faint">
          <MapPin />
          {provinceName(s.provinceCode)}
          <em />
          {chinaDate(s.createdAt)} 建档
        </div>
      </div>
      <div className="cx-metrics" role="group" aria-label="学校概况">
        {stats.map(([name, Icon, n, action, key]) => (
          <button
            key={key}
            data-act={key}
            aria-label={
              "查看" + name + "，共 " + n + (key === "teaching" ? " 门" : " 人")
            }
            onClick={action}
          >
            <span className="ix-tile">
              <Icon />
            </span>
            <span className="ix-count">
              <small>{name}</small>
              <b>{n}</b>
            </span>
            <span className="ix-arrow">
              <ChevronRight />
            </span>
          </button>
        ))}
      </div>
      <nav className="cx-tabs" aria-label="学校信息">
        {(
          [
            ["accounts", "管理员账号"],
            ["teaching", "教学与认证"],
            ["history", "操作记录"],
          ] as const
        ).map(([id, text]) => (
          <button
            key={id}
            aria-pressed={section === id}
            onClick={() => setSection(id)}
          >
            {text}
          </button>
        ))}
      </nav>
      <div className="cx-panels">
        {section === "accounts" ? (
          <Accounts school={s} />
        ) : section === "history" ? (
          <div className="cx-column">
            <Records school={s} kind="history" inline />
          </div>
        ) : (
          <div className="cx-column">
            <Pair label="课程总数">{s.courseCount} 门</Pair>
            <Pair label="教学班">{s.classroomCount} 个</Pair>
            <Pair label="工程认证学院">{s.collegeCount} 个</Pair>
            <Pair label="参与认证专业">{s.majorCount} 个</Pair>
            <div className={s.collegeCount ? "z-attention" : "z-info"}>
              {s.collegeCount
                ? "仍有关联的认证学院，暂时无法永久解除合作。"
                : "未关联工程认证学院。解除合作前请核对账号和课程影响。"}
            </div>
            <button onClick={() => open({ kind: "terminate", school: s })}>
              <ListChecks />
              检查解除合作影响
            </button>
          </div>
        )}
      </div>
    </>
  );
}

function Accounts({ school: s }: { school: School }) {
  const { open, accountPosition } = useDirectory();
  const list = useRef<HTMLDivElement>(null);
  if (!s.members.length && !s.pausedAt) return <EmptyAccounts school={s} />;
  const rows = schoolAccounts(s.members, accountPosition);
  const compact = rows.total > 2;
  const help = s.pausedAt ? "暂停说明" : s.pending ? s.reason : "交接说明";
  return (
    <div className="cx-tableau">
      <div className="cx-row-title">
        <div className="ac-status">
          <strong>
            {s.pausedAt ? "学校访问已暂停" : s.ready.length + " 位已激活"}
          </strong>
          {compact && (
            <button
              className={"z-link ac-help" + (s.pending ? " pending" : "")}
              aria-label={help}
              onClick={() => open({ kind: "journey", school: s })}
            >
              {s.pending ? <CircleAlert /> : <Info />}
              <span>{help}</span>
            </button>
          )}
        </div>
        {s.pausedAt ? (
          <button
            className="z-link"
            onClick={() => open({ kind: "resume", school: s })}
          >
            恢复合作
          </button>
        ) : (
          <button
            className="z-link"
            onClick={() => open({ kind: "create", schoolId: s.id })}
          >
            <Plus />
            新增管理员
          </button>
        )}
      </div>
      <div
        className="cx-people"
        key={rows.page}
        ref={list}
        role="region"
        aria-label={`本校管理员，第 ${rows.page} 页`}
        tabIndex={0}
      >
        {rows.items.map((a) => (
          <Person key={a.id} school={s} admin={a} />
        ))}
        {!compact && <Journey school={s} />}
      </div>
      <AccountPager list={list} rows={rows} />
    </div>
  );
}

function Person({ admin: a, school: s }: { admin: Admin; school: School }) {
  const { open } = useDirectory();
  const state = adminState(a, s);
  return (
    <div className="cx-person">
      <button
        className="z-link"
        onClick={() => open({ kind: "profile", admin: a })}
      >
        <span className="cx-avatar" aria-hidden>
          {Array.from(a.displayName)[0]}
        </span>
        <span>
          <b>
            {a.displayName}
            <Status warning={state !== "已启用"}>{state}</Status>
          </b>
          <small>{a.email ?? "未设置邮箱"}</small>
        </span>
      </button>
      <span className="z-faint">
        {a.lastLoginAt ? (
          <>
            上次登录 <span>{dateTime(a.lastLoginAt)}</span>
          </>
        ) : (
          "尚未登录"
        )}
      </span>
      <div className="z-actions">
        {!s.pausedAt &&
          (!isEnabled(a) ? (
            <button onClick={() => open({ kind: "enable", admin: a })}>
              启用
            </button>
          ) : !firstLogin(a) && s.enabled.length > 1 && !a.handoverFromId ? (
            <button onClick={() => open({ kind: "handover", admin: a })}>
              交接
            </button>
          ) : null)}
        <button
          className="z-icon"
          aria-label={a.displayName + "的账号操作"}
          onClick={() => open({ kind: "account", admin: a })}
        >
          <Ellipsis />
        </button>
      </div>
      <PasswordControls admin={a} />
    </div>
  );
}
export function Journey({ school: s }: { school: School }) {
  const { open, refresh, busy, todo, select, close } = useDirectory();
  const next = todo.find((item) => item.id !== s.id);
  const waiting = s.enabled.find((a) => a.handoverFromId);
  const source = s.enabled.find((a) => a.id === waiting?.handoverFromId);
  const current = source ?? s.ready[0];
  const unready = s.enabled.find((a) => a.mustChangePassword);
  const canInvite = current && !current.handoverFromId && !waiting;
  let title = "管理员交接",
    step = -1,
    description = "",
    button = null;
  if (s.pausedAt) {
    title = "已暂停合作";
    description = "学校资料和账号绑定已保留，恢复合作后可继续管理。";
  } else if (waiting && source) {
    step = waiting.mustChangePassword ? 1 : 2;
    description =
      step === 1
        ? waiting.displayName +
          " 需从管理员入口登录并完成改密，原管理员仍可使用。"
        : waiting.displayName +
          " 已激活。确认交接后，" +
          source.displayName +
          " 的账号将停用。";
    if (step === 2)
      button = (
        <button
          className="z-primary"
          onClick={() => open({ kind: "handover", admin: source })}
        >
          确认交接
        </button>
      );
  } else if (unready) {
    title = firstLogin(unready) ? "等待管理员激活" : "等待管理员改密";
    description =
      unready.displayName +
      " 需使用登录邮箱和" +
      (firstLogin(unready) ? "初始" : "临时") +
      "密码登录管理员入口，完成改密后刷新状态。";
  } else if (!s.ready.length) {
    title = "需启用管理员";
    description = "该校目前没有启用的管理员，可启用已有账号或新增管理员。";
  } else if (s.ready.length > 1) {
    title = "多人管理";
    description = "如需交接，请在原管理员所在行选择「交接」，再指定接任人。";
  } else if (canInvite) {
    step = 0;
    description = "目前仅有一位已激活的管理员。接任人完成首次改密后才能交接。";
    button = (
      <button
        className="z-primary"
        onClick={() => open({ kind: "create", schoolId: s.id, from: current })}
      >
        邀请接任人
      </button>
    );
  }
  if (!button && !s.pausedAt && unready)
    button = (
      <button
        disabled={busy}
        onClick={() => {
          close();
          void refresh();
        }}
      >
        <RefreshCw />
        刷新状态
      </button>
    );
  return (
    <>
      <div className="cx-journey">
        <div className="z-row">
          <span className="cx-title">
            {s.pausedAt ? <CirclePause /> : <ArrowRightLeft />}
            {title}
          </span>
          {button}
        </div>
        {step >= 0 && (
          <div className="cx-steps">
            {["邀请接任人", "激活账号", "确认交接"].map((value, i) => (
              <Step key={value} index={i} current={step} title={value} />
            ))}
          </div>
        )}
        <div className="z-faint">{description}</div>
      </div>
      {next && !s.pending && !s.pausedAt && (
        <button
          className="z-link"
          onClick={() => {
            close();
            select(next.id, true);
          }}
        >
          <ArrowRight />
          下一所待处理学校 · {next.name}
        </button>
      )}
    </>
  );
}
function Step({
  index,
  current,
  title,
}: {
  index: number;
  current: number;
  title: string;
}) {
  return (
    <>
      {index > 0 && <em />}
      <span
        className={index < current ? "cx-step done" : "cx-step"}
        aria-current={index === current ? "step" : undefined}
      >
        <i>{index < current ? <Check size={12} /> : index + 1}</i>
        {title}
      </span>
    </>
  );
}
