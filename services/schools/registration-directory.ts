import universities from "./moe-2026-06-17.json";
import type { SchoolOption } from "./types";

// 教育部普通和成人高校名单 https://www.moe.gov.cn/jyb_xxgk/s5743/s5744/202606/t20260618_1441074.html
export const directory = new Map(universities.map((u) => ["moe:" + u.code, u]));
const aliases: Record<string, string> = {
  北京大学: "北大",
  清华大学: "清华",
  南京信息工程大学: "南信大 nuist",
  南京大学: "南大",
  浙江大学: "浙大",
  中国科学技术大学: "中科大",
  上海交通大学: "上海交大 上交",
  西安交通大学: "西交大",
  中国人民大学: "人大",
  哈尔滨工业大学: "哈工大",
  北京航空航天大学: "北航",
  北京师范大学: "北师大",
  华中科技大学: "华科",
  武汉大学: "武大",
  东南大学: "东大",
  中山大学: "中大",
  四川大学: "川大",
  山东大学: "山大",
  厦门大学: "厦大",
  重庆大学: "重大",
  中国传媒大学: "中传",
  北京理工大学: "北理工",
};
export function registrationOptions(existing: SchoolOption[]) {
  const byName = new Map(universities.map((u) => [u.name, u]));
  const names = new Set(existing.map((s) => s.name.trim()));
  return [
    ...existing,
    ...Array.from(directory, ([id, u]) => ({ id, name: u.name })).filter(
      (s) => !names.has(s.name),
    ),
  ].map((s: SchoolOption) => {
    const u = byName.get(s.name.trim());
    return {
      ...s,
      provinceCode: s.provinceCode ?? u?.provinceCode,
      search: [s.name, u?.initials, aliases[s.name]].join(" ").toLowerCase(),
    };
  });
}
