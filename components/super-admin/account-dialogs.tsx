"use client";

import { useState } from "react";
import { History, Power, Trash2, User, ArrowRightLeft } from "lucide-react";
import { useDirectory } from "./directory-context";
import {
  type Admin,
  type School,
  type Dialog,
  isEnabled,
  adminState,
  firstLogin,
  canRemove,
  dateTime,
  adminPath,
} from "./directory-model";
import { Intro, Pair, PasswordControls } from "./directory-shared";
import { Modal, Cancel } from "./modal";

function Identity({ admin: a, school: s }: { admin: Admin; school?: School }) {
  return (
    <>
      {s ? <Intro school={s} /> : <p>未绑定学校</p>}
      <div className="z-compact">
        <Pair label="姓名">{a.displayName}</Pair>
        <Pair label="登录邮箱">{a.email ?? "未设置邮箱"}</Pair>
        <Pair label="账号状态">{adminState(a, s)}</Pair>
        <Pair label="最近登录">{dateTime(a.lastLoginAt)}</Pair>
      </div>
    </>
  );
}

function Transfer({ admin: a, school: s }: { admin: Admin; school: School }) {
  const { open, mutate, focusSchool, refresh, close, all } = useDirectory();
  const incoming = s.enabled.find((v) => v.handoverFromId === a.id);
  const candidates = s.ready.filter(
    (v) =>
      v.id !== a.id &&
      (!incoming || incoming.id === v.id) &&
      (!v.handoverFromId || v.handoverFromId === a.id),
  );
  const [target, setTarget] = useState(candidates[0]?.id ?? "");
  const chosen = candidates.find((v) => v.id === target);
  if (!candidates.length) {
    return (
      <Modal
        title={incoming ? "等待接任人完成改密" : "先添加接任管理员"}
        actions={
          <>
            <Cancel />
            {incoming ? (
              <button
                className="z-primary"
                onClick={() => {
                  close();
                  void refresh();
                }}
              >
                刷新状态
              </button>
            ) : (
              <button
                className="z-primary"
                onClick={() =>
                  open({ kind: "create", schoolId: s.id, from: a })
                }
              >
                邀请接任人
              </button>
            )}
          </>
        }
      >
        <Intro school={s} />
        <div className="z-attention">
          目前没有其他可接任的管理员。完成交接前，{a.displayName} 的账号将保留。
        </div>
        {incoming && (
          <>
            <p>{incoming.displayName} 需要使用管理员入口登录并完成改密。</p>
            <PasswordControls admin={incoming} />
          </>
        )}
      </Modal>
    );
  }
  return (
    <Modal
      title="管理员交接"
      actions={
        <>
          <Cancel />
          <button
            disabled={!chosen}
            className="z-primary"
            onClick={() => {
              if (!chosen) return;
              void mutate(
                adminPath(a),
                "PATCH",
                { action: "handover", replacementId: chosen.id },
                (_, fresh) => {
                  if (!all) focusSchool(s.id, fresh);
                  open({
                    kind: "completed",
                    schoolId: s.id,
                    from: a.displayName,
                    to: chosen.displayName,
                  });
                },
              );
            }}
          >
            确认交接
          </button>
        </>
      }
    >
      <Intro school={s} />
      <Pair label="原管理员">
        {a.displayName} · {a.email}
      </Pair>
      <label>
        选择已激活的接任人
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          {candidates.map((b) => (
            <option key={b.id} value={b.id}>
              {b.displayName} · {b.email}
            </option>
          ))}
        </select>
      </label>
      <div className="z-attention">
        交接后将停用原管理员账号并注销其登录会话，保留历史操作记录。
      </div>
    </Modal>
  );
}

export function AccountDialog({
  dialog: d,
}: {
  dialog: Extract<Dialog, { admin: Admin }>;
}) {
  const { lookup, open, mutate, setMessage, secret } = useDirectory();
  const a = d.admin,
    s = lookup.get(a.schoolId ?? "");
  const protectedAccount = !canRemove(a, s);
  const transferAllowed =
    s && !s.pausedAt && isEnabled(a) && !firstLogin(a) && !a.handoverFromId;
  const showHistory = () =>
    open({ kind: "members", list: "history", school: s, from: a });
  const handover = () => open({ kind: "handover", admin: a });
  if (d.kind === "profile")
    return (
      <Modal
        title="管理员详情"
        actions={
          <>
            {s && (
              <button className="z-link ix-record-link" onClick={showHistory}>
                <History />
                操作记录
              </button>
            )}
            <Cancel label="关闭" />
            {s?.pausedAt ? (
              <button
                className="z-primary"
                onClick={() => open({ kind: "resume", school: s })}
              >
                恢复合作
              </button>
            ) : transferAllowed ? (
              <button className="z-primary" onClick={handover}>
                管理员交接
              </button>
            ) : (
              <button onClick={() => open({ kind: "account", admin: a })}>
                更多操作
              </button>
            )}
          </>
        }
      >
        <Identity admin={a} school={s} />
        <PasswordControls admin={a} />
        {protectedAccount && (
          <div className="z-attention">
            这是该校唯一可用的管理员。停用或删除前，需先完成管理员交接。
          </div>
        )}
        {isEnabled(a) && firstLogin(a) && !s?.pausedAt && (
          <div className="z-info">
            管理员本人登录并修改初始密码后，账号将自动激活。
          </div>
        )}
      </Modal>
    );
  if (d.kind === "account")
    return (
      <Modal title="账号操作">
        {s && <Intro school={s} />}
        <Pair label={a.displayName}>{a.email}</Pair>
        <div className="z-options">
          <button onClick={() => open({ kind: "profile", admin: a })}>
            <User />
            查看详情
          </button>
          {transferAllowed && (
            <button onClick={handover}>
              <ArrowRightLeft />
              管理员交接
            </button>
          )}
          {s && !s.pausedAt && (
            <button
              onClick={() =>
                open({ kind: isEnabled(a) ? "disable" : "enable", admin: a })
              }
            >
              <Power />
              {isEnabled(a) ? "停用账号" : "启用账号"}
            </button>
          )}
          {s && (
            <button onClick={showHistory}>
              <History />
              该校操作记录
            </button>
          )}
          {!s?.pausedAt && (
            <button
              className="z-warn"
              onClick={() => open({ kind: "delete", admin: a })}
            >
              <Trash2 />
              删除管理员
            </button>
          )}
        </div>
      </Modal>
    );
  if (
    s &&
    (d.kind === "handover" ||
      (protectedAccount && (d.kind === "disable" || d.kind === "delete")))
  )
    return <Transfer school={s} admin={a} />;
  if (d.kind === "reset")
    return (
      <Modal
        title="重置管理员密码"
        actions={
          <>
            <Cancel />
            <button className="z-primary" onClick={() => void secret(a, true)}>
              确认重置
            </button>
          </>
        }
      >
        <Identity admin={a} school={s} />
        <div className="z-attention">
          将随机生成新密码。原密码立即失效，已登录设备将全部退出。下次登录必须修改密码。
        </div>
      </Modal>
    );
  const remove = d.kind === "delete";
  const operation = remove ? "删除" : d.kind === "enable" ? "启用" : "停用";
  const remaining = s
    ? s.ready.filter((user) => user.id !== a.id).length +
      Number(d.kind === "enable" && !a.mustChangePassword)
    : 0;
  function submit() {
    void mutate(
      adminPath(a),
      remove ? "DELETE" : "PATCH",
      remove ? undefined : { action: d.kind },
      () => setMessage(a.displayName + " 的账号已" + operation + "。"),
    );
  }
  return (
    <Modal
      title={operation + "管理员账号"}
      actions={
        <>
          <Cancel />
          <button
            className={remove ? "z-danger" : "z-primary"}
            onClick={submit}
          >
            确认{operation}
          </button>
        </>
      }
    >
      <Identity admin={a} school={s} />
      {s && <Pair label="操作后可用管理员">{remaining} 位</Pair>}
      <div className={remove ? "z-attention" : "z-info"}>
        {remove
          ? "账号将无法登录，登录邮箱将释放。历史业务与审计记录保留，此操作无法撤销。"
          : d.kind === "enable"
            ? "恢复账号登录权限。若账号尚未完成改密，仍需先改密。"
            : "停用将注销现有会话，之后可重新启用。"}
      </div>
    </Modal>
  );
}
