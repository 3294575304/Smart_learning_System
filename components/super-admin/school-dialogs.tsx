"use client";
import { useState } from "react";
import {
  Pencil,
  UserPlus,
  History,
  CirclePause,
  CirclePlay,
  Unlink,
  Info,
} from "lucide-react";
import { provinceName } from "@/services/schools/provinces";
import { terminatePartnerSchoolSchema } from "@/services/super-admin/school-operations-schemas";
import { useDirectory } from "./directory-context";
import {
  type Dialog,
  type School,
  schoolPath,
  chinaDate,
  dateTime,
} from "./directory-model";
import { Intro, Pair } from "./directory-shared";
import { Cancel, Modal } from "./modal";

function Impact({ school: s }: { school: School }) {
  return (
    <div className="z-compact">
      <Pair label="涉及账号">{s.boundUsers} 个</Pair>
      <Pair label="管理员">{s.adminCount} 位</Pair>
      <Pair label="教师">{s.teacherCount} 位</Pair>
      <Pair label="学生">{s.studentCount} 位</Pair>
      <Pair label="课程与教学班">
        {s.courseCount} 门课 · {s.classroomCount} 个班
      </Pair>
    </div>
  );
}
export function SchoolDialog({
  dialog: d,
}: {
  dialog: Extract<Dialog, { school: School }>;
}) {
  const {
    open,
    mutate,
    focusSchool,
    all,
    setMessage,
    setError,
    select,
    close,
    busy,
  } = useDirectory();
  const [name, setName] = useState("");
  const s = d.school;
  const toggle = s.pausedAt ? "恢复合作" : "暂停合作";
  function update() {
    const removing = d.kind === "terminate";
    if (removing) {
      const parsed = terminatePartnerSchoolSchema.safeParse({
        confirmName: name,
      });
      if (!parsed.success || parsed.data.confirmName !== s.name) {
        setError("请输入与学校名称完全一致的全称。");
        return;
      }
    }
    void mutate(
      schoolPath(s),
      removing ? "DELETE" : "PATCH",
      removing ? { confirmName: name.trim() } : { action: d.kind },
      (_, fresh) => {
        if (!all) focusSchool(removing ? "" : s.id, fresh);
        setMessage(
          s.name +
            "已" +
            (removing ? "解除合作，关联账号已停用并解绑。" : toggle + "。"),
        );
      },
    );
  }
  if (d.kind === "more")
    return (
      <Modal title="更多操作">
        <Intro school={s} />
        <div className="z-options">
          <button onClick={() => open({ kind: "details", school: s })}>
            <Info />
            学校详情
          </button>
          <button onClick={() => open({ kind: "school", school: s })}>
            <Pencil />
            编辑学校信息
          </button>
          {!s.pausedAt && (
            <button onClick={() => open({ kind: "create", schoolId: s.id })}>
              <UserPlus />
              为该校新建管理员
            </button>
          )}
          <button
            onClick={() =>
              open({ kind: "members", list: "history", school: s })
            }
          >
            <History />
            查看操作记录
          </button>
          <button
            onClick={() =>
              open({ kind: s.pausedAt ? "resume" : "pause", school: s })
            }
          >
            {s.pausedAt ? <CirclePlay /> : <CirclePause />}
            {toggle}
          </button>
          <button
            className="z-warn"
            onClick={() => open({ kind: "terminate", school: s })}
          >
            <Unlink />
            解除合作关系
          </button>
        </div>
      </Modal>
    );
  if (d.kind === "details")
    return (
      <Modal
        title="学校详情"
        actions={
          <>
            <button
              className="z-link ix-record-link"
              onClick={() =>
                open({ kind: "members", school: s, list: "history" })
              }
            >
              操作记录
            </button>
            <button onClick={() => open({ kind: "more", school: s })}>
              更多操作
            </button>
            <button
              className="z-primary"
              onClick={() => {
                close();
                select(s.id, true);
              }}
            >
              管理账号
            </button>
          </>
        }
      >
        <Intro school={s} />
        <div className="z-stack">
          <Pair label="所在地区">{provinceName(s.provinceCode)}</Pair>
          <Pair label="建档日期">{chinaDate(s.createdAt)}</Pair>
          {s.pausedAt && <Pair label="暂停时间">{dateTime(s.pausedAt)}</Pair>}
        </div>
        <div className="z-section">
          <h3>账号概况</h3>
          <div className="z-stack">
            <Pair label="已激活管理员">
              {s.ready.length} / {s.adminCount}
            </Pair>
            <Pair label="教师账号">{s.teacherCount} 人</Pair>
            <Pair label="学生账号">{s.studentCount} 人</Pair>
          </div>
        </div>
        <div className="z-section">
          <h3>教学与认证</h3>
          <div className="z-stack">
            <Pair label="课程与教学班">
              {s.courseCount} 门课 · {s.classroomCount} 个班
            </Pair>
            <Pair label="工程教育认证">
              {s.collegeCount} 个学院 · {s.majorCount} 个专业
            </Pair>
          </div>
        </div>
        {s.ready.length === 1 && (
          <div className="z-attention">
            该校只有一位已激活的管理员。停用或删除前请先完成管理员交接。
          </div>
        )}
      </Modal>
    );
  if (d.kind === "terminate") {
    const blocked = s.collegeCount > 0;
    return (
      <Modal
        title="解除合作前检查"
        actions={
          <>
            <Cancel />
            {blocked ? (
              s.pausedAt ? (
                <button onClick={() => open({ kind: "details", school: s })}>
                  学校详情
                </button>
              ) : (
                <button
                  className="z-primary"
                  onClick={() => open({ kind: "pause", school: s })}
                >
                  改为暂停合作
                </button>
              )
            ) : (
              <button
                className="z-danger"
                disabled={busy || name.trim() !== s.name}
                onClick={update}
              >
                确认解除合作
              </button>
            )}
          </>
        }
      >
        <Intro school={s} />
        <Impact school={s} />
        <p>
          永久解除将删除学校记录，停用并解绑关联账号、注销登录会话，同时停用课程模板和题库分类。此操作不可撤销。
        </p>
        {blocked ? (
          <div className="z-attention">
            暂时无法解除。该校仍关联 {s.collegeCount} 个认证学院和{" "}
            {s.majorCount} 个专业，请先处理关联数据。
          </div>
        ) : (
          <label>
            输入学校全称确认解除
            <input
              autoComplete="off"
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={s.name}
            />
          </label>
        )}
      </Modal>
    );
  }
  return (
    <Modal
      title={toggle}
      actions={
        <>
          <Cancel />
          <button className="z-primary" onClick={update}>
            确认{toggle}
          </button>
        </>
      }
    >
      <Intro school={s} />
      <Impact school={s} />
      <div className={s.pausedAt ? "z-info" : "z-attention"}>
        {s.pausedAt
          ? "恢复学校访问权限。需重新登录，之前停用或待激活的账号保持原状态。"
          : "该校所有账号将退出登录，暂停期间无法重新登录。学校资料、账号绑定和教学数据全部保留，可随时恢复。"}
      </div>
    </Modal>
  );
}
