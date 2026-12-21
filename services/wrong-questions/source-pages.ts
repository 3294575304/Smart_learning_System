// 先按最新出错时间聚合来源，普通分组不跨页，超大组按单次重练上限拆分。
export function sourcePages(
  rows: { id: string; source: string }[],
  size: number,
) {
  const groups = new Map<string, string[]>();
  for (const row of rows) {
    const group = groups.get(row.source) ?? [];
    group.push(row.id);
    groups.set(row.source, group);
  }
  const pages: string[][] = [];
  for (const group of groups.values()) {
    for (let i = 0; i < group.length; i += 50) {
      const part = group.slice(i, i + 50);
      const last = pages.at(-1);
      if (last && last.length + part.length <= size) last.push(...part);
      else pages.push(part);
    }
  }
  return pages;
}
