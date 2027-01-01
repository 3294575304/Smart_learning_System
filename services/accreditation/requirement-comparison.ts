import type { Report } from "./calculation.mjs";
import { normalizeCourseName } from "./helpers";
import type { Plan } from "./schemas";

export type ComparisonSide = {
  plan: Plan | null;
  report: Report;
  version?: string;
};
export type ComparisonRow = {
  left: Report["requirements"];
  right: Report["requirements"];
  kind: "direct" | "refer" | "pending" | "split" | "absent";
  reason: string;
  notice?: string;
  delta: number | null;
};

const clean = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/gu, "")
    .replace(/[。.;；]+$/u, "");
function pointText(s: string) {
  return clean(s).replace(/^(?:指标点|观测点)?\d+[-－—.]\d+[.、:：]?/u, "");
}

// 先去掉编号再识别冒号，避免把“毕业要求 1：工程知识”读成“毕业要求 1”。
function requirementParts(name: string) {
  const text = name
    .normalize("NFKC")
    .trim()
    .replace(
      /^(?:(?:毕业要求|gr)\s*\d+\s*[.、:—-]?|\d+(?:\s*[.、:—-]|\s+))\s*/iu,
      "",
    );
  const colon = text.indexOf(":");
  return colon < 0
    ? { title: text, description: "" }
    : {
        title: text.slice(0, colon).trim(),
        description: text.slice(colon + 1),
      };
}

export function requirementTitle(name: string) {
  return requirementParts(name).title || name;
}

// 只归一化明确的等义写法。原题名仍用于展示、精确匹配和已保存的人工决定。
function equivalentTitle(title: string) {
  return title
    .replace(/与/gu, "和")
    .replace(/^个人及团队$/u, "个人和团队")
    .replace(/^现代工具的?使用$/u, "使用现代工具")
    .replace(/^团队合作$/u, "团队协作")
    .replace(/^设计[和及/]开发解决方案$/u, "设计开发解决方案");
}

// ID 只在各自方案中定位证据。不同版本允许重排指标点、课程和历史多 OBJ。
function prepare({ plan, report }: ComparisonSide) {
  const points = new Map(plan?.points.map((p) => [p.id, p]));
  const results = new Map(report.points.map((p) => [p.id, p]));
  const courses = new Map(plan?.courses.map((c) => [c.name, c]));
  function evidence(id: string) {
    const p = points.get(id),
      result = results.get(id);
    if (
      !p ||
      !result ||
      !p.supports.length ||
      p.supports.length !== result.details?.length
    )
      return null;
    const description = pointText(p.description);
    if (!description || description !== pointText(result.description))
      return null;
    const supports = [];
    for (const s of p.supports) {
      const c = courses.get(s.course);
      if (
        !c ||
        !s.goals?.length ||
        !result.details.some(
          (d) => d.course === s.course && d.weight === s.weight,
        )
      )
        return null;
      const goals = [];
      for (const g of s.goals) {
        const goal = c.goals.find((item) => item.id === g.id);
        if (!goal) return null;
        goals.push(JSON.stringify([g.id, clean(goal.name), g.weight]));
      }
      supports.push({
        course: normalizeCourseName(s.course),
        weight: s.weight,
        goals: goals.sort(),
      });
    }
    return { description, supports };
  }
  return report.requirements.map((req) => {
    const { title: rawTitle, description } = requirementParts(req.name);
    const title = clean(rawTitle);
    const items = (req.points ?? []).map(evidence);
    const own = plan?.points.filter((p) => p.id.startsWith(req.id + "-")) ?? [];
    const complete =
      items.length &&
      items.length === own.length &&
      own.every((p) => req.points.includes(p.id)) &&
      items.every((p) => p !== null)
        ? items
        : null;
    return {
      req,
      title,
      equivalent: equivalentTitle(title),
      description: clean(description),
      complete,
    };
  });
}

type Item = ReturnType<typeof prepare>[number];

// 比较指标点与其支撑关系的组合，避免课程相同但分配给不同指标点时误判。
function signature(points: NonNullable<Item["complete"]>, depth: number) {
  return JSON.stringify(
    points
      .map((p) =>
        JSON.stringify([
          p.description,
          depth
            ? p.supports
                .map((s) =>
                  JSON.stringify([s.course, s.weight, s.goals].slice(0, depth)),
                )
                .sort()
            : [],
        ]),
      )
      .sort(),
  );
}

function difference(a: Item, b: Item) {
  if (!a.complete || !b.complete) return "指标点或课程支撑材料不完整";
  if (signature(a.complete, 0) !== signature(b.complete, 0)) {
    // 指标点改写或增减后，单独比较该要求下的课程，避免把文字变化误报为换课。
    const courses = (points: NonNullable<Item["complete"]>) =>
      new Set(points.flatMap((p) => p.supports.map((s) => s.course)));
    const left = courses(a.complete),
      right = courses(b.complete);
    return left.size === right.size && [...left].every((c) => right.has(c))
      ? "指标点不同"
      : "指标点、支撑课程不同";
  }
  if (signature(a.complete, 1) !== signature(b.complete, 1))
    return "支撑课程不同";
  if (signature(a.complete, 2) !== signature(b.complete, 2))
    return "课程权重不同";
  if (signature(a.complete, 3) !== signature(b.complete, 3))
    return "课程目标或 OBJ 映射不同";
  return "";
}

// 近似名称仅作建议，不能据此判定两个分数可直接比较。
function topic(title: string) {
  return equivalentTitle(title)
    .replace(/^个人和团队$/u, "团队协作")
    .replace(/^设计[和/]开发/u, "设计开发");
}
function similar(a: Item, b: Item) {
  const x = topic(a.title),
    y = topic(b.title);
  return (
    !!x &&
    !!y &&
    (x === y ||
      (Math.min(x.length, y.length) >= 3 && (x.includes(y) || y.includes(x))))
  );
}
function unique<T>(values: T[]) {
  return values.length === 1 ? values[0] : undefined;
}

// 只有分项均能唯一对应时才合为一行，合并值不重复用于两个分项。
function titleParts(item: Item, others: Set<Item>) {
  const titles = item.title.split(/[与和、/及]/u);
  if (titles.length < 2 || titles.some((t) => !t)) return [];
  const targets: Item[] = [];
  for (const t of titles) {
    const target = unique(
      [...others].filter((o) => topic(o.title) === topic(t)),
    );
    if (!target || targets.includes(target)) return [];
    targets.push(target);
  }
  return targets;
}

// 名称没有分隔符时，仍可由完全一致且不重叠的指标点组合识别拆分。
function parts(item: Item, others: Set<Item>) {
  const byTitle = titleParts(item, others);
  if (byTitle.length || !item.complete || item.complete.length < 2)
    return byTitle;
  const descriptions = new Set(item.complete.map((p) => p.description));
  if (descriptions.size !== item.complete.length) return [];
  const targets = [...others].filter((o) =>
    o.complete?.every((p) => descriptions.has(p.description)),
  );
  if (targets.length < 2) return [];
  for (const target of targets) {
    for (const p of target.complete ?? []) {
      if (!descriptions.delete(p.description)) return [];
    }
  }
  return descriptions.size === 0 ? targets : [];
}

/** 先尊重已保存的选择，再按名称自动对应。缺分、历史汇总和拆分项不计算差值。 */
export function compareRequirements(
  left: ComparisonSide,
  right: ComparisonSide,
  decisions: Record<number, number | null> = {},
  excludedRight: readonly number[] = [],
): ComparisonRow[] {
  const first = prepare(left),
    second = prepare(right);
  const version = (s: ComparisonSide) =>
    clean(s.version || s.plan?.version || "");
  const sameVersion = !!version(left) && version(left) === version(right);
  const l = new Set(first),
    r = new Set(second);
  const rows: ComparisonRow[] = [];
  function add(
    xs: Item[],
    ys: Item[],
    kind: ComparisonRow["kind"],
    reason: string,
    delta: number | null = null,
    notice?: string,
  ) {
    for (const x of xs) l.delete(x);
    for (const y of ys) r.delete(y);
    rows.push({
      left: xs.map((x) => x.req),
      right: ys.map((y) => y.req),
      kind,
      reason,
      ...(notice && { notice }),
      delta,
    });
  }
  const sameMeaning = (x: Item, y: Item) =>
    !!x.equivalent && x.equivalent === y.equivalent;
  function pair(x: Item, y: Item) {
    const a = x.req.value,
      b = y.req.value;
    if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b))
      return add([x], [y], "refer", "达成度尚未出分");
    const equivalent = sameMeaning(x, y);
    const why = difference(x, y);
    // 等义且材料齐全时，跨版本也直接比较各届原有达成度，支撑变化仅作提示。
    if (why && (!equivalent || !x.complete || !y.complete))
      return add([x], [y], "refer", why);
    if (!equivalent && x.description !== y.description)
      return add([x], [y], "refer", "毕业要求描述不同");
    const matchLabel =
      x.title !== y.title
        ? "名称含义相同"
        : sameVersion
          ? "同版同名"
          : "跨版同名";
    add(
      [x],
      [y],
      "direct",
      equivalent
        ? matchLabel + (why ? "（" + why + "）" : "")
        : "指标点与课程支撑一致",
      Number((a - b).toFixed(12)),
      why,
    );
  }
  for (const y of r) {
    if (excludedRight.includes(y.req.id))
      add([], [y], "absent", "已确认无对应项");
  }
  for (const x of l) {
    const id = decisions[x.req.id];
    if (id === undefined) continue;
    if (id === null) {
      add([x], [], "absent", "已确认无对应项");
      continue;
    }
    const y = unique([...r].filter((item) => item.req.id === id));
    if (y && first.filter((item) => decisions[item.req.id] === id).length === 1)
      pair(x, y);
    else add([x], [], "pending", "对应项不存在或被重复选择");
  }
  function match(test: (x: Item, y: Item) => boolean, confirmed: boolean) {
    for (const x of l) {
      const y = unique([...r].filter((o) => test(x, o)));
      if (!y || !unique([...l].filter((o) => test(o, y)))) continue;
      if (confirmed) pair(x, y);
      else add([x], [y], "pending", "名称不同，需核对对应关系");
    }
  }
  match((a, b) => !!a.title && a.title === b.title, true);
  // 仅当存在重名时才用完整描述消除歧义，不能用编号猜测对应关系。
  match(
    (a, b) =>
      !!a.title &&
      a.title === b.title &&
      !!a.description &&
      a.description === b.description,
    true,
  );
  // 原名完全一致的优先，剩余项目只在双方均有唯一等义候选时自动配对。
  match(sameMeaning, true);
  // 先收集双向候选。若同一项能组成多组，不能靠遍历顺序裁定。
  const groups = [
    ...[...l].map((x) => ({ xs: [x], ys: parts(x, r) })),
    ...[...r].map((y) => ({ xs: parts(y, l), ys: [y] })),
  ].filter((group) => group.xs.length && group.ys.length);
  for (const { xs, ys } of groups) {
    if (
      xs.every((x) => unique(groups.filter((g) => g.xs.includes(x)))) &&
      ys.every((y) => unique(groups.filter((g) => g.ys.includes(y))))
    ) {
      add(xs, ys, "split", xs.length === 1 ? "一项对应多项" : "多项对应一项");
    }
  }
  match(similar, false);
  match(
    (a, b) =>
      !!(
        a.complete &&
        b.complete &&
        signature(a.complete, 0) === signature(b.complete, 0)
      ),
    false,
  );
  for (const x of l) add([x], [], "absent", "未找到唯一对应项");
  for (const y of r) add([], [y], "absent", "仅对比届有此项");
  const index = (row: ComparisonRow) =>
    row.left.length
      ? left.report.requirements.indexOf(row.left[0])
      : first.length + right.report.requirements.indexOf(row.right[0]);
  return rows.sort((a, b) => index(a) - index(b));
}
