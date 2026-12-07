import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { ObjectiveScopePoint } from "./mapping-scope";

export async function loadConfirmedObjectiveScope(
  courseId: string,
  syllabusStructureId: string | null,
  graphVersionId: string | null,
  scope: { chapterCode?: string | null; conceptIds?: readonly string[] } = {},
  db: Prisma.TransactionClient = prisma,
) {
  if (!graphVersionId) return [];
  const [nodes, links] = await Promise.all([
    db.publishedKnowledgeGraphNode.findMany({
      where: {
        graphVersionId,
        graphVersion: { courseId },
        nodeType: "KNOWLEDGE_POINT",
        ...(scope.conceptIds?.length
          ? { conceptId: { in: [...scope.conceptIds] } }
          : {}),
        ...(scope.chapterCode
          ? {
              incomingEdges: {
                some: {
                  relationType: "CONTAINS",
                  fromNode: { nodeType: "CHAPTER", code: scope.chapterCode },
                },
              },
            }
          : {}),
      },
      select: { id: true, conceptId: true, code: true, name: true },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    }),
    syllabusStructureId
      ? db.conceptObjectiveLink.findMany({
          where: { courseId, syllabusStructureId, source: "MANUAL" },
          select: { conceptId: true, objectiveCode: true },
          orderBy: { objectiveCode: "asc" },
        })
      : [],
  ]);
  const byConcept = new Map<string, string[]>();
  for (const { conceptId, objectiveCode } of links) {
    const codes = byConcept.get(conceptId) ?? [];
    codes.push(objectiveCode);
    byConcept.set(conceptId, codes);
  }
  return nodes.map((node): ObjectiveScopePoint & { id: string } => ({
    ...node,
    objectiveCodes: byConcept.get(node.conceptId) ?? [],
  }));
}
