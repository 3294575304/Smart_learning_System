"use client";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { KeyRound } from "lucide-react";
import { PROVINCES } from "@/services/schools/provinces";
import {
  createPartnerSchoolSchema,
  createSchoolAdminSchema,
  type CreatePartnerSchoolData,
} from "@/services/super-admin/provisioning-schemas";
import type {
  CreatedSchoolAdmin,
  CreatedPartnerSchool,
} from "@/services/super-admin/provisioning-types";
import {
  provisionAdminSchema,
  type ProvisionAdminData,
} from "@/services/super-admin/admin-operations-schemas";
import { useDirectory, type Issued } from "./directory-context";
import { type Dialog, type School, schoolPath } from "./directory-model";
import { Cancel, Modal } from "./modal";

function Actions({ label }: { label: string }) {
  return (
    <>
      <Cancel />
      <button type="submit" form="directory-editor" className="z-primary">
        {label}
      </button>
    </>
  );
}

export function SchoolForm({ school: s }: { school?: School }) {
  const { mutate, focusSchool, setMessage, open, schools } = useDirectory();
  const {
    handleSubmit,
    register,
    watch,
    formState: { errors },
  } = useForm<CreatePartnerSchoolData>({
    resolver: zodResolver(createPartnerSchoolSchema),
    defaultValues: { name: s?.name ?? "", provinceCode: s?.provinceCode ?? "" },
  });
  const name = watch("name");
  const match = schools.find(
    (v) =>
      v.id !== s?.id &&
      v.name.toLowerCase() === name.normalize("NFKC").trim().toLowerCase(),
  );
  function submit(values: CreatePartnerSchoolData) {
    if (match) return;
    void mutate<CreatedPartnerSchool>(
      s ? schoolPath(s) : "/api/super-admin/schools",
      s ? "PATCH" : "POST",
      s ? { action: "edit", ...values } : values,
      (value, fresh) => {
        focusSchool(value.id, fresh);
        if (s) setMessage("已更新学校资料。");
        else open({ kind: "created", schoolId: value.id, name: value.name });
      },
    );
  }
  return (
    <Modal
      title={s ? "编辑学校信息" : "添加合作学校"}
      actions={<Actions label={s ? "保存修改" : "添加学校"} />}
    >
      <form
        id="directory-editor"
        className="sd-list"
        noValidate
        onSubmit={handleSubmit(submit)}
      >
        <label>
          学校全称
          <input
            {...register("name")}
            autoComplete="organization"
            maxLength={120}
            placeholder="请输入学校全称"
            required
          />
        </label>
        {errors.name && (
          <p role="alert" className="sd-error">
            {errors.name.message}
          </p>
        )}
        {match && (
          <div className="z-attention" role="alert">
            学校已在目录中。
            <button
              className="z-link"
              type="button"
              onClick={() => {
                open(null);
                focusSchool(match.id, null);
              }}
            >
              查看该校
            </button>
          </div>
        )}
        <label>
          所在地区
          <select {...register("provinceCode")} required>
            <option value="">请选择所在省级地区</option>
            {PROVINCES.map((v) => (
              <option key={v.code} value={v.code}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        {errors.provinceCode && (
          <p className="sd-error" role="alert">
            {errors.provinceCode.message}
          </p>
        )}
        {!s && (
          <p className="z-info">添加学校后，可继续为该校开通管理员账号。</p>
        )}
      </form>
    </Modal>
  );
}

export function AdminForm({
  entry,
}: {
  entry: Extract<Dialog, { kind: "create" }>;
}) {
  const {
    schools,
    mutate,
    open,
    setMessage,
    setError,
    focusSchool,
    all,
    setAdminFilters,
  } = useDirectory();
  const options = schools.filter((s) => !s.pausedAt);
  const [manual, setManual] = useState(false);
  const from = entry.from;
  const {
    handleSubmit,
    register,
    formState: { errors },
  } = useForm<ProvisionAdminData>({
    resolver: zodResolver(provisionAdminSchema),
    defaultValues: {
      schoolId: entry.schoolId ?? (options.length === 1 ? options[0].id : ""),
      displayName: "",
      email: "",
      handoverFromId: from?.id,
    },
  });
  async function submit(
    values: ProvisionAdminData,
    event?: React.BaseSyntheticEvent,
  ) {
    const body = manual ? new FormData(event?.target) : null;
    const manualData = manual
      ? createSchoolAdminSchema.safeParse({
          schoolId: values.schoolId,
          email: values.email,
          displayName: values.displayName,
          password: body?.get("password"),
          confirmPassword: body?.get("confirmPassword"),
        })
      : null;
    if (manualData && !manualData.success) {
      setError(manualData.error.issues[0]?.message ?? "请检查初始密码。");
      return;
    }
    await mutate<CreatedSchoolAdmin & Partial<Issued>>(
      "/api/super-admin/administrators",
      "POST",
      manualData?.data ?? values,
      (value, fresh) => {
        if (all) {
          setAdminFilters((prev) => ({
            ...prev,
            schoolId: value.school.id,
            keyword: "",
            status: "全部",
            page: 1,
          }));
        } else {
          focusSchool(value.school.id, fresh, value.id);
        }
        setMessage(
          value.displayName +
            " 的账号已创建，请将登录邮箱和初始密码单独交给本人。",
        );
        if (value.password)
          open({
            kind: "secret",
            adminId: value.id,
            schoolName: value.school.name,
            name: value.displayName,
            email: value.email,
            password: value.password,
            retained: Boolean(value.retained),
            temporary: false,
            title: from ? "接任账号已创建" : "管理员账号已创建",
          });
      },
    );
  }
  if (!options.length)
    return (
      <Modal
        title="新建管理员"
        actions={
          <>
            <Cancel />
            <button
              className="z-primary"
              onClick={() => open({ kind: "school" })}
            >
              添加学校
            </button>
          </>
        }
      >
        <div className="z-info">
          当前没有可用的合作学校，请先添加学校或恢复已有学校的合作。
        </div>
      </Modal>
    );
  return (
    <Modal
      title={from ? "邀请接任人" : "新建管理员"}
      actions={<Actions label={from ? "创建接任账号" : "创建管理员"} />}
    >
      <form
        id="directory-editor"
        className="sd-list"
        onSubmit={handleSubmit(submit)}
        noValidate
      >
        <label>
          绑定学校
          <select {...register("schoolId")} disabled={Boolean(from)} required>
            <option value="">请选择合作学校</option>
            {options.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        {errors.schoolId && (
          <p className="sd-error" role="alert">
            {errors.schoolId.message}
          </p>
        )}
        <label>
          {from ? "接任人姓名" : "管理员姓名"}
          <input
            {...register("displayName")}
            maxLength={50}
            required
            autoComplete="off"
            placeholder="请输入姓名"
          />
        </label>
        {errors.displayName && (
          <p className="sd-error" role="alert">
            {errors.displayName.message}
          </p>
        )}
        <label>
          登录邮箱
          <input
            type="email"
            {...register("email")}
            maxLength={254}
            required
            autoComplete="off"
            placeholder="请输入管理员邮箱"
          />
        </label>
        {errors.email && (
          <p className="sd-error" role="alert">
            {errors.email.message}
          </p>
        )}
        <div className="pw-ticket">
          <b>
            <KeyRound />
            初始密码
          </b>
          {!from && (
            <label className="sd-check">
              <input
                type="checkbox"
                checked={manual}
                onChange={(e) => {
                  setManual(e.target.checked);
                  setError("");
                }}
              />
              自定义初始密码
            </label>
          )}
          {manual ? (
            <>
              <label>
                初始密码
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  maxLength={72}
                  required
                />
              </label>
              <label>
                确认初始密码
                <input
                  name="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                  maxLength={72}
                  required
                />
              </label>
            </>
          ) : (
            <p>
              系统将随机生成初始密码，创建后可复制。请单独交给本人，系统不会发送邮件。
            </p>
          )}
        </div>
        <p className="z-info">
          {from
            ? "接任人首次登录改密后，需再次确认交接，才会停用 " +
              from.displayName +
              " 的账号。"
            : "请使用管理员入口登录，首次登录必须修改密码。"}
        </p>
      </form>
    </Modal>
  );
}
