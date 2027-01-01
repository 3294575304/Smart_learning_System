import {
  Archive,
  Calculator,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock3,
  FileText,
  LockKeyhole,
  Pencil,
  RotateCcw,
  Search,
  Send,
  Undo2,
} from "lucide-react";

const visuals = {
  editable: { Icon: Pencil, ink: "text-[#036493]", fill: "bg-[#e5f5ff]" },
  readonly: { Icon: LockKeyhole, ink: "text-[#47566b]", fill: "bg-[#edf1f6]" },
  archived: { Icon: Archive, ink: "text-[#47566b]", fill: "bg-[#edf1f6]" },
  historical: { Icon: FileText, ink: "text-[#47566b]", fill: "bg-[#edf1f6]" },
  pending: { Icon: Clock3, ink: "text-[#934c00]", fill: "bg-[#fff2d8]" },
  withdrawn: { Icon: Undo2, ink: "text-[#7241b4]", fill: "bg-[#f2ecff]" },
  revoked: { Icon: RotateCcw, ink: "text-[#7241b4]", fill: "bg-[#f2ecff]" },
  submitted: { Icon: Send, ink: "text-[#3e4eb2]", fill: "bg-[#ebefff]" },
  reviewing: { Icon: Search, ink: "text-[#3e4eb2]", fill: "bg-[#ebefff]" },
  publishing: { Icon: Clock3, ink: "text-[#3e4eb2]", fill: "bg-[#ebefff]" },
  returned: { Icon: CircleAlert, ink: "text-[#b82642]", fill: "bg-[#ffebee]" },
  overdue: { Icon: CircleAlert, ink: "text-[#b82642]", fill: "bg-[#ffebee]" },
  approved: { Icon: CircleCheck, ink: "text-[#00684f]", fill: "bg-[#e1f7ed]" },
  trial: { Icon: Calculator, ink: "text-[#036493]", fill: "bg-[#e5f5ff]" },
  neutral: { Icon: FileText, ink: "text-slate-600", fill: "bg-slate-100" },
};

type Appearance = keyof typeof visuals;

// 报告进度和档案使用长短两种文案。只映射展示样式，不从标签反推权限或审核结果。
const appearances = new Map<string, Appearance>([
  ["可编辑", "editable"],
  ["只读", "readonly"],
  ["已归档", "archived"],
  ["历史补录", "historical"],
  ["未建批次", "neutral"],
  ["无此批次", "neutral"],
  ["未指定专业管理员", "pending"],
  ["待上传", "pending"],
  ["待核对", "pending"],
  ["需改进", "pending"],
  ["采集中", "pending"],
  ["待我院处理", "pending"],
  ["待上传方案", "pending"],
  ["资料准备中", "pending"],
  ["草稿", "pending"],
  ["待送审", "pending"],
  ["待专业提交", "pending"],
  ["待报送", "pending"],
  ["已收齐", "approved"],
  ["未送审", "editable"],
  ["待补齐", "pending"],
  ["需补正", "returned"],
  ["已报送", "submitted"],
  ["待本院确认", "pending"],
  ["已撤回", "withdrawn"],
  ["已撤销", "withdrawn"],
  ["已撤销发布", "revoked"],
  ["学院已撤销发布", "revoked"],
  ["已提交", "submitted"],
  ["待受理", "submitted"],
  ["待学院受理", "submitted"],
  ["送审稿", "submitted"],
  ["待院级审核", "reviewing"],
  ["待审批", "reviewing"],
  ["待审核", "reviewing"],
  ["院级审核", "reviewing"],
  ["院级审核中", "reviewing"],
  ["复核中", "reviewing"],
  ["学院复核中", "reviewing"],
  ["复核完成", "publishing"],
  ["待发布", "publishing"],
  ["已退回", "returned"],
  ["已退回补正", "returned"],
  ["已确认", "approved"],
  ["已上传", "approved"],
  ["已配置", "approved"],
  ["已通过", "approved"],
  ["已发布", "approved"],
  ["正式结果", "approved"],
  ["试算", "trial"],
  ["试算草稿", "trial"],
  ["待院级分派", "pending"],
  ["待专业反馈", "pending"],
  ["待教师反馈", "pending"],
  ["待验收", "reviewing"],
  ["待院级验收", "reviewing"],
  ["待校级办结", "publishing"],
  ["已办结", "approved"],
  ["已验收", "approved"],
  ["逾期待反馈", "overdue"],
]);

function appearance(status: string): Appearance {
  const label = status.split(" · ", 1)[0].replace(/ V\d+$/, "");
  // 院级和校级进度分别附带「复核中 1/12」「学院复核 1/12」，保留实际计数。
  if (/^(?:复核中|学院复核)\s*\d+\s*\/\s*\d+$/.test(label)) return "reviewing";
  return appearances.get(label) ?? "neutral";
}

export function StatusIcon({
  status,
  selected = false,
  timeline = false,
}: {
  status: string;
  selected?: boolean;
  timeline?: boolean;
}) {
  const { Icon, ink, fill } = visuals[appearance(status)];
  return timeline ? (
    <span
      className={
        "grid size-8 shrink-0 place-items-center rounded-full " +
        ink +
        " " +
        fill
      }
    >
      <Icon size={15} aria-hidden />
    </span>
  ) : (
    <Icon
      size={13}
      aria-hidden
      className={"shrink-0 " + (selected ? "" : ink)}
    />
  );
}

export function EvaluationBadge({
  status,
  children,
  title,
  className = "",
  compact = false,
  arrow = false,
}: {
  status: string;
  children?: React.ReactNode;
  title?: string;
  className?: string;
  compact?: boolean;
  arrow?: boolean;
}) {
  const key = appearance(status);
  const { Icon, ink, fill } = visuals[key];
  return (
    <span
      data-evaluation-status={key}
      title={title}
      className={[
        "inline-flex max-w-full items-center justify-center gap-1 rounded-[7px] align-middle font-semibold",
        compact
          ? "px-1.5 py-0.5 text-[11px] leading-4"
          : "px-2.5 py-1 text-xs leading-4",
        ink,
        fill,
        className,
      ].join(" ")}
    >
      <Icon size={compact ? 12 : 13} className="shrink-0" aria-hidden />
      {children ?? status}
      {arrow && <ChevronRight size={12} className="shrink-0" aria-hidden />}
    </span>
  );
}
