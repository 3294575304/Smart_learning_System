"use client";

import { useState } from "react";
import { CircleHelp } from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";

export function UsageGuide({ period }: { period: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="u-btn" type="button" onClick={() => setOpen(true)}>
        <CircleHelp size={15} />
        统计口径
      </button>
      <AdminModal
        open={open}
        size="xl"
        title="统计口径与指标说明"
        description={period + " · 北京时间，起止日期均计入"}
        onClose={() => setOpen(false)}
      >
        <dl className="divide-y divide-slate-100 text-sm">
          {[
            [
              "学校范围",
              "已登记按学校 ID 去重，含已暂停及未绑定高校管理员的学校。已绑定指至少关联一位未删除的高校管理员，与账号是否启用分开统计。",
            ],
            [
              "期间活跃学校",
              "所选期间有账号审计活动、报告申请或已发送 AI 请求，满足任一项即计入。未关联学校的用量单列，不计入学校数。",
            ],
            [
              "账号",
              "地图仅统计学校名下未删除的师生账号。工作台统计全平台各角色账号。登录账号按最近登录时间统计，审计活跃账号按期间操作记录去重。",
            ],
            [
              "AI 请求与返回率",
              "按调用时的学校和日志记录时间统计，每次重试单独计数。已发送 = 模型返回 + 失败。返回率 = 返回次数 ÷ 已发送次数。发送前拦截单列，无调用时比率显示为“—”。",
            ],
            [
              "用量与费用",
              "仅按已计量 Token 和当前统一费率估算，含已计量的失败与重试。全部缺失时无法估算，部分缺失时仅显示已计量部分。以服务商账单为准。",
            ],
            [
              "教学质量报告",
              "按发起人当前学校和申请时间归集，每个版本计一份。报告和请求可能跨天。正文回退后成功生成的版本仍计入成稿，模型返回不代表已成稿。",
            ],
            [
              "报告质量与使用",
              "成稿率分母为已结束的申请，初检就绪率只计有初检记录的成稿。确认率和取件率均以成稿为分母。正式取件按已下载正式 DOCX 的版本去重。缺少关联日志时不推算请求数。",
            ],
          ].map(([title, body]) => (
            <div
              key={title}
              className="grid gap-2 py-3 sm:grid-cols-[9rem_1fr]"
            >
              <dt className="font-semibold text-slate-900">{title}</dt>
              <dd className="leading-6 text-slate-600">{body}</dd>
            </div>
          ))}
        </dl>
      </AdminModal>
    </>
  );
}
