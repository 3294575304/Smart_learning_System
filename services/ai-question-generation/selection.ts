export const maxGenerationObjectives = 20;
export const maxGenerationConcepts = 200;
export function resolveGenerationSelection(
  input: string | undefined,
  available: ReadonlySet<string>,
) {
  const requested = [
    ...new Set(
      (input ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  ];
  const valid = requested.filter((id) => available.has(id));
  if (valid.length > maxGenerationConcepts)
    return {
      ids: [],
      error:
        "每次最多选择 " + maxGenerationConcepts + " 个知识点，请返回分批选择。",
    };
  return {
    ids: valid,
    error:
      requested.length !== valid.length
        ? "部分知识点已失效，请返回刷新后重新选择。"
        : null,
  };
}
export const genericGenerationObjectives = [
  { code: "KNOWLEDGE", title: "知识" },
  { code: "ABILITY", title: "能力" },
  { code: "LITERACY", title: "素养" },
] as const;

export function generationObjectiveCodes(value: {
  objectiveCode?: string | null;
  objectiveCodes?: readonly string[];
}): readonly string[] {
  return (
    value.objectiveCodes ?? (value.objectiveCode ? [value.objectiveCode] : [])
  );
}

interface GenerationNode {
  id: string;
  code: string;
  name: string;
  nodeType: string;
  sortOrder: number;
  chapterIds: string[];
}

const natural = new Intl.Collator("zh-CN", { numeric: true });

export function groupGenerationConcepts<T extends GenerationNode>(
  nodes: readonly T[],
  chapterCode = "",
) {
  const compare = (first: T, second: T) =>
    first.sortOrder - second.sortOrder ||
    natural.compare(first.code, second.code) ||
    first.code.localeCompare(second.code) ||
    first.id.localeCompare(second.id);
  const chapters = nodes
    .filter((node) => node.nodeType === "CHAPTER")
    .sort(compare);
  const chapterById = new Map(chapters.map((node) => [node.id, node]));
  const groups = new Map<string | null, T[]>();
  const selected = chapters.find((node) => node.code === chapterCode);
  for (const point of nodes
    .filter((node) => node.nodeType === "KNOWLEDGE_POINT")
    .sort(compare)) {
    if (chapterCode && (!selected || !point.chapterIds.includes(selected.id)))
      continue;
    const chapter =
      selected ?? chapters.find((node) => point.chapterIds.includes(node.id));
    const id = chapter?.id ?? null;
    const current = groups.get(id) ?? [];
    current.push(point);
    groups.set(id, current);
  }
  return {
    chapters,
    groups: [...chapters.map((node) => node.id), null].flatMap((id) => {
      const points = groups.get(id);
      return points?.length
        ? [{ chapter: id ? chapterById.get(id) : undefined, points }]
        : [];
    }),
  };
}
