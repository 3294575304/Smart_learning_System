export function planBadgeClass(label: string, textOnly = false) {
  switch (label) {
    case "已通过":
      return textOnly ? "text-emerald-800" : "bg-emerald-100 text-emerald-800";
    case "待复核":
      return textOnly ? "text-sky-800" : "bg-sky-100 text-sky-800";
    case "已退回":
      return textOnly ? "text-rose-800" : "bg-rose-100 text-rose-800";
    case "待报送":
      return textOnly ? "text-amber-800" : "bg-amber-100 text-amber-800";
    default:
      return textOnly ? "text-slate-700" : "bg-slate-100 text-slate-700";
  }
}
