export interface MappingCatalogSource {
  id: string;
  title: string;
  type: string;
  origin?: string;
  tags?: string[];
  graphBindingSets: Array<{
    id: string;
    bindings?: Array<{
      conceptId: string;
      bindingType: string;
    }>;
  }>;
}

export interface MappingCatalogConceptMeta {
  conceptId: string;
  name: string;
  chapterKey: string;
  chapterTitle: string;
}

export function buildMappingQuestionCatalog(
  questions: MappingCatalogSource[],
  conceptMetaById?: Map<string, MappingCatalogConceptMeta>,
) {
  return questions.map((question) => {
    const bindings = question.graphBindingSets.flatMap(
      (set) => set.bindings ?? [],
    );
    const boundConceptIds = [...new Set(bindings.map((b) => b.conceptId))];
    const boundChapterKeys = [
      ...new Set(
        boundConceptIds
          .map((id) => conceptMetaById?.get(id)?.chapterKey)
          .filter((key): key is string => Boolean(key)),
      ),
    ];
    const boundConceptNames = boundConceptIds
      .map((id) => conceptMetaById?.get(id)?.name)
      .filter((name): name is string => Boolean(name));

    return {
      id: question.id,
      title: question.title,
      type: question.type,
      origin: question.origin ?? "MANUAL",
      tags: question.tags ?? [],
      isBound: question.graphBindingSets.length > 0,
      bindingQuestionId: question.id,
      boundConceptIds,
      boundChapterKeys,
      boundConceptNames,
    };
  });
}
