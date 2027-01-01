"use client";
import { useEffect, useRef, useState } from "react";
import {
  School as IconSchool,
  GraduationCap,
  Presentation,
  Clipboard,
  KeyRound,
  ShieldCheck,
  CheckCircle2,
} from "lucide-react";
import { useDirectory } from "./directory-context";
import { Intro, Records } from "./directory-shared";
import type { Dialog } from "./directory-model";
import { AccountDialog } from "./account-dialogs";
import { SchoolDialog } from "./school-dialogs";
import { Journey } from "./school-overview";
import { AdminForm, SchoolForm } from "./provisioning-forms";

import { Modal, Cancel } from "./modal";
function MemberDialog({
  dialog: d,
}: {
  dialog: Extract<Dialog, { kind: "members" }>;
}) {
  const { open, close } = useDirectory();
  const { school: s, list, from } = d;
  if (list === "history")
    return (
      <Modal
        title="操作记录"
        actions={
          <>
            {from && (
              <button
                className="z-link ix-record-link"
                onClick={() => open({ kind: "profile", admin: from })}
              >
                返回管理员详情
              </button>
            )}
            <Cancel label="关闭" />
          </>
        }
      >
        <Records school={s} kind={list} />
      </Modal>
    );
  if (!s) return null;
  const teacher = list === "teachers",
    count = teacher ? s.teacherCount : s.studentCount,
    name = teacher ? "教师" : "学生";
  const needs = !s.pausedAt && !s.members.length && !count;
  return (
    <Modal
      title={name + "名册 · " + count + " 人"}
      actions={
        <>
          <button onClick={() => open({ kind: "details", school: s })}>
            学校详情
          </button>
          {needs ? (
            <button
              className="z-primary"
              onClick={() => open({ kind: "create", schoolId: s.id })}
            >
              添加首位管理员
            </button>
          ) : (
            <button className="z-primary" onClick={close}>
              完成
            </button>
          )}
        </>
      }
    >
      <Intro school={s} />
      {count ? (
        <Records school={s} kind={list} />
      ) : (
        <div className="ix-empty ix-roster">
          <span className="ix-emblem">
            {teacher ? <Presentation /> : <GraduationCap />}
          </span>
          <h3>暂无{name}账号</h3>
          <p>
            {needs
              ? "可先添加首位管理员，再由校方管理" + name + "账号。"
              : "学校添加账号后，名单将在这里显示。"}
          </p>
        </div>
      )}
    </Modal>
  );
}

function SecretDialog({
  dialog: d,
}: {
  dialog: Extract<Dialog, { kind: "secret" }>;
}) {
  const { close, open, data } = useDirectory();
  const [status, setStatus] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  // Drop the actual value from React state when the display window ends.
  useEffect(() => {
    const expire = () => open(null);
    const timeout = window.setTimeout(expire, 30000);
    const hidden = () => {
      if (document.hidden && d.retained) expire();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [d, open]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(d.password);
      setStatus("已复制密码。");
    } catch {
      ref.current?.select();
      setStatus("已选中密码，请使用系统复制功能。");
    }
  }
  const a = data.admins.find((item) => item.id === d.adminId);
  return (
    <Modal
      title={d.title}
      actions={
        <>
          {a && (
            <button
              className="z-link ix-record-link"
              onClick={() => open({ kind: "profile", admin: a })}
            >
              管理员详情
            </button>
          )}
          <button className="z-primary" onClick={close}>
            完成
          </button>
        </>
      }
    >
      <div className="pw-owner">
        <span className="cx-avatar">{Array.from(d.name)[0]}</span>
        <div className="pw-summary">
          <strong>{d.name}</strong>
          <small>
            {d.schoolName} · {d.email}
          </small>
        </div>
      </div>
      <div className="pw-ticket">
        <b>
          <KeyRound />
          {d.temporary ? "临时密码" : "初始密码"}
        </b>
        <div className="pw-token">
          <input
            ref={ref}
            aria-label="待交付密码"
            autoComplete="off"
            spellCheck={false}
            readOnly
            value={d.password}
            onFocus={(e) => e.currentTarget.select()}
          />
          <button type="button" onClick={() => void copy()}>
            <Clipboard />
            复制
          </button>
        </div>
        {status && (
          <span className="pw-copy-state" role="status">
            {status}
          </span>
        )}
        <p className="z-faint">
          30 秒后自动关闭。请单独交给本人，下次登录必须修改密码。
        </p>
      </div>
      {!d.retained && (
        <div className="z-attention" role="alert">
          未配置临时凭据密钥，此密码仅显示一次。请立即复制，关闭后只能重置。
        </div>
      )}
      <div className="pw-check">
        <ShieldCheck />
        本次操作已记录，记录中不含密码。
      </div>
    </Modal>
  );
}

export function DirectoryDialogs({ dialog: d }: { dialog: Dialog }) {
  const { open, close, lookup, todo, select } = useDirectory();
  switch (d.kind) {
    case "school":
      return <SchoolForm school={d.school} />;
    case "created":
      return (
        <Modal
          title="合作学校已添加"
          actions={
            <>
              <Cancel label="返回目录" />
              <button
                className="z-primary"
                onClick={() => open({ kind: "create", schoolId: d.schoolId })}
              >
                添加首位管理员
              </button>
            </>
          }
        >
          <div className="sd-inline">
            <IconSchool />
            {d.name}
          </div>
          <p>下一步可为该校开通管理员账号。</p>
        </Modal>
      );
    case "create":
      return <AdminForm entry={d} />;
    case "members":
      return <MemberDialog dialog={d} />;
    case "secret":
      return <SecretDialog dialog={d} />;
    case "journey":
      return (
        <Modal title="管理员状态与交接">
          <Intro school={d.school} />
          <Journey school={d.school} />
        </Modal>
      );
    case "completed": {
      const school = lookup.get(d.schoolId),
        next = todo.find((s) => s.id !== d.schoolId);
      return (
        <Modal
          title="交接完成"
          actions={
            <>
              {school && (
                <button
                  className="z-link ix-record-link"
                  onClick={() =>
                    open({ kind: "members", school, list: "history" })
                  }
                >
                  查看记录
                </button>
              )}
              <Cancel label="完成" />
              {next && (
                <button
                  className="z-primary"
                  onClick={() => {
                    close();
                    select(next.id, true);
                  }}
                >
                  下一所待处理学校
                </button>
              )}
            </>
          }
        >
          <div className="sd-inline">
            <CheckCircle2 />
            {school?.name}
          </div>
          <p>
            {d.to} 已接任。{d.from} 的账号已停用，原登录会话已注销。
          </p>
        </Modal>
      );
    }
    case "more":
    case "details":
    case "pause":
    case "resume":
    case "terminate":
      return <SchoolDialog dialog={d} />;
    default:
      return <AccountDialog dialog={d} />;
  }
}
