/** 只转换培养方案的展示文案，审批接口和历史记录继续使用原始状态。 */
export function planStatusLabel(status?: string | null, archived = false) {
  switch (status) {
    case "待审核":
      return "待复核";
    case "已通过":
      return "已通过";
    case "已退回":
      return "已退回";
    case "草稿":
    case "":
    case undefined:
    case null:
      return archived ? "历史归档" : "待报送";
    default:
      return status;
  }
}
