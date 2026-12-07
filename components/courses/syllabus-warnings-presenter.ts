import type { SyllabusParseOutput } from "@/services/syllabus-parsing/schemas";

export type SyllabusReviewSectionId =
  | "syllabus-info"
  | "syllabus-objectives"
  | "syllabus-chapters"
  | "syllabus-practice"
  | "syllabus-assessments"
  | "syllabus-materials";

export interface PresentedSyllabusWarning {
  id: string;
  level: "action" | "info";
  badge?: "需手动补充" | "建议核对";
  text: string;
  targetSectionId?: SyllabusReviewSectionId;
  actionLabel?: string;
}

const ENGLISH_FIELD_LABELS: Array<[RegExp, string]> = [
  [/\bobjectiveAssessmentMappings\b/gi, "课程目标考核占比"],
  [/\ballocationRate\b/gi, "目标占比"],
  [/\bprerequisites\b/gi, "知识点先后修关系"],
  [/\bkeyTopics\b/gi, "课程重点"],
  [/\bdifficultTopics\b/gi, "课程难点"],
  [/\bpracticeItems\b/gi, "实践项目"],
  [/\bknowledgePoints\b/gi, "知识点"],
  [/\bassessmentMethod\b/gi, "考核方式"],
  [/\bsourceRefs\b/gi, "原文页码"],
  [/\bcourseInfo\b/gi, "课程基本信息"],
  [/\bcourseCode\b/gi, "课程代码"],
  [/\bcourseName\b/gi, "课程名称"],
  [/\btotalHours\b/gi, "总学时"],
  [/\btheoryHours\b/gi, "理论学时"],
  [/\bpracticeHours\b/gi, "实践学时"],
  [/\bcredits\b/gi, "学分"],
];

function sanitizeTechnicalJargon(raw: string): string {
  let text = raw.trim();
  for (const [pattern, replacement] of ENGLISH_FIELD_LABELS) {
    text = text.replace(pattern, replacement);
  }
  text = text
    .replace(/[，,]\s*已置为\s*null[。.]?/gi, "，尚未填写，请对照大纲补充。")
    .replace(/已置为\s*null/gi, "尚未填写")
    .replace(/置为\s*null/gi, "暂留空")
    .replace(/为\s*null/gi, "尚未填写")
    .replace(/\bnull\b/gi, "空值")
    .replace(/\bundefined\b/gi, "空值")
    .replace(/[，,]\s*[^，,。；;]*?(?:返回|为)空数组[。.]?/gu, "。")
    .replace(/(?:返回|为)空数组/gu, "暂无内容")
    .replace(/空数组/gu, "暂无内容")
    .replace(/\s+/g, " ")
    .replace(/[，,]\s*[。.]$/u, "。")
    .trim();
  return text;
}

function inferTargetSection(text: string): {
  targetSectionId: SyllabusReviewSectionId;
  actionLabel: string;
} {
  if (/考核|权重|占比|评定|目标分解|成绩比例/u.test(text)) {
    return {
      targetSectionId: "syllabus-assessments",
      actionLabel: "去第 5 节核对",
    };
  }
  if (/实验|实训|实践/u.test(text)) {
    return {
      targetSectionId: "syllabus-practice",
      actionLabel: "去第 4 节核对",
    };
  }
  if (/章节|第\s*\d+\s*章|知识点|编号|重点|难点|先修/u.test(text)) {
    return {
      targetSectionId: "syllabus-chapters",
      actionLabel: "去第 3 节核对",
    };
  }
  if (/课程目标|目标\s*\d+|OBJ-/iu.test(text)) {
    return {
      targetSectionId: "syllabus-objectives",
      actionLabel: "去第 2 节核对",
    };
  }
  if (/教材|参考资料|书目/u.test(text)) {
    return {
      targetSectionId: "syllabus-materials",
      actionLabel: "去第 6 节核对",
    };
  }
  return {
    targetSectionId: "syllabus-info",
    actionLabel: "去第 1 节核对",
  };
}

/**
 * 将 AI 与规则产出的原始解析提示转化为面向授课教师的自然中文，
 * 同时完成：技术黑话清洗、同类去重、需处理/说明分级、定位引导与实时表单联动。
 */
export function presentSyllabusWarnings(
  rawWarnings: readonly string[],
  structure: SyllabusParseOutput,
): {
  actionItems: PresentedSyllabusWarning[];
  infoItems: PresentedSyllabusWarning[];
} {
  const actionItems: PresentedSyllabusWarning[] = [];
  const infoItems: PresentedSyllabusWarning[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (item: PresentedSyllabusWarning, dedupKey: string) => {
    if (seenKeys.has(dedupKey)) return;
    seenKeys.add(dedupKey);
    if (item.level === "action") actionItems.push(item);
    else infoItems.push(item);
  };

  for (const raw of rawWarnings) {
    const trimmed = raw.trim();
    if (!trimmed) continue;

    // 1. 缺失学分（合并 AI 与规则两条重复提示，且填完学分后实时消除）
    if (
      /学分/u.test(trimmed) &&
      /缺失|未提取|null|留空|补充/iu.test(trimmed) &&
      !/已按原文.*校正/u.test(trimmed)
    ) {
      if (structure.courseInfo.credits != null) continue;
      pushUnique(
        {
          id: "missing-credits",
          level: "action",
          badge: "需手动补充",
          text: "未从大纲中提取到「学分」，请对照原文件手动补充（生成教学质量报告前需完善）。",
          targetSectionId: "syllabus-info",
          actionLabel: "去第 1 节补充",
        },
        "missing-credits",
      );
      continue;
    }

    // 2. 缺失总学时（填完后实时消除）
    if (/总学时/u.test(trimmed) && /缺失|未提取|null|补充/iu.test(trimmed)) {
      if (structure.courseInfo.totalHours != null) continue;
      pushUnique(
        {
          id: "missing-total-hours",
          level: "action",
          badge: "需手动补充",
          text: "未从大纲中提取到「总学时」，请对照原文件在第 1 节手动补充。",
          targetSectionId: "syllabus-info",
          actionLabel: "去第 1 节补充",
        },
        "missing-total-hours",
      );
      continue;
    }

    // 3. 缺失授课学院（填完后实时消除）
    if (/授课学院/u.test(trimmed) && /缺失|未提取|null/iu.test(trimmed)) {
      if (structure.courseInfo.teachingCollege?.trim()) continue;
      pushUnique(
        {
          id: "missing-college",
          level: "action",
          badge: "需手动补充",
          text: "未从大纲中提取到「授课学院」，教学质量报告封面需要确认学院信息。",
          targetSectionId: "syllabus-info",
          actionLabel: "去第 1 节补充",
        },
        "missing-college",
      );
      continue;
    }

    // 4. 缺失适用专业（填完后实时消除）
    if (/适用专业/u.test(trimmed) && /缺失|未提取|null/iu.test(trimmed)) {
      if (structure.courseInfo.applicableMajors?.trim()) continue;
      pushUnique(
        {
          id: "missing-majors",
          level: "action",
          badge: "需手动补充",
          text: "未从大纲中提取到「适用专业」，教学质量报告封面需要确认专业信息。",
          targetSectionId: "syllabus-info",
          actionLabel: "去第 1 节补充",
        },
        "missing-majors",
      );
      continue;
    }

    // 5. 先修关系为空（非阻塞说明）
    if (
      /prerequisites|先后?修.*(?:依赖|关系)|知识点依赖关系/iu.test(trimmed) &&
      /未提供|未标明|未列出|空数组|暂无/u.test(trimmed)
    ) {
      pushUnique(
        {
          id: "info-prerequisites",
          level: "info",
          text: "大纲原文未标明知识点先后修关系，后续可在知识图谱中按需补充。",
        },
        "info-prerequisites",
      );
      continue;
    }

    // 6. 重点/难点为空（非阻塞说明）
    if (
      /keyTopics|difficultTopics|重点与难点|重点、难点|重难点/iu.test(
        trimmed,
      ) &&
      /未单独列出|未列出|未提供|未标明|空数组|暂无/u.test(trimmed)
    ) {
      pushUnique(
        {
          id: "info-topics",
          level: "info",
          text: "大纲原文未单独标出课程重点与难点，后续可在知识图谱中按需标记。",
        },
        "info-topics",
      );
      continue;
    }

    // 7. 实践项目为空（非阻塞说明）
    if (
      /practiceItems|实践项目/iu.test(trimmed) &&
      /未单独列出|未提供|空数组|暂无/u.test(trimmed)
    ) {
      if (structure.practiceItems.length > 0) continue;
      pushUnique(
        {
          id: "info-practice",
          level: "info",
          text: "大纲原文未单独列出实验或实践项目，如本课程有实践环节可在第 4 节手动补充。",
        },
        "info-practice",
      );
      continue;
    }

    // 8. 考核目标分解缺失
    if (
      /objectiveAssessmentMappings|课程目标分解|各考核方式.*目标占比/iu.test(
        trimmed,
      ) &&
      /空数组|缺少|未给出|未提供|null/iu.test(trimmed)
    ) {
      if (
        structure.objectiveAssessmentMappings.length > 0 &&
        structure.objectiveAssessmentMappings.every(
          (item) => item.allocationRate != null,
        )
      ) {
        continue;
      }
      pushUnique(
        {
          id: "missing-assessment-mappings",
          level: "action",
          badge: "需手动补充",
          text: "大纲原文未给出各考核方式下的课程目标占比，请在第 5 节「考核映射」中确认或补充。",
          targetSectionId: "syllabus-assessments",
          actionLabel: "去第 5 节补充",
        },
        "missing-assessment-mappings",
      );
      continue;
    }

    // 9. 其余提示：清洗掉一切技术黑话，保留原语义并智能分类与配跳转
    const cleaned = sanitizeTechnicalJargon(trimmed);
    if (!cleaned) continue;

    const isInformational = /Mock Provider|已按原文.*校正|已由程序/u.test(
      cleaned,
    );
    if (isInformational) {
      pushUnique(
        {
          id: `info-${seenKeys.size}`,
          level: "info",
          text: cleaned,
        },
        `text:${cleaned}`,
      );
      continue;
    }

    const { targetSectionId, actionLabel } = inferTargetSection(cleaned);
    const needsSupplement = /缺失|未提取|尚未填写|补充|需完善/u.test(cleaned);
    pushUnique(
      {
        id: `action-${seenKeys.size}`,
        level: "action",
        badge: needsSupplement ? "需手动补充" : "建议核对",
        text: cleaned,
        targetSectionId,
        actionLabel: needsSupplement
          ? actionLabel.replace("核对", "补充")
          : actionLabel,
      },
      `text:${cleaned}`,
    );
  }

  return { actionItems, infoItems };
}
