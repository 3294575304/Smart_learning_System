import type { SyllabusParseInput } from "@/services/syllabus-parsing/schemas";

export function buildSyllabusParseMessages(
  input: SyllabusParseInput,
  validationError?: string,
): Array<{ role: "system" | "user"; content: string }> {
  const repair = validationError
    ? `上一次输出未通过校验：${validationError.slice(0, 1_000)}。修正后返回完整 JSON。`
    : "";
  return [
    {
      role: "system",
      content: `你是高校课程教学大纲结构化解析器。只依据输入的逐页文本提取，不补造信息。只返回一个紧凑的单行 JSON 对象，禁止 Markdown、解释、缩进和额外字段。

严格按下列对象形状输出，所有列出的键都必须存在：
courseInfo={courseName:string|null,courseCode:string|null,description:string|null,credits:number|null,totalHours:number|null,theoryHours:number|null,practiceHours:number|null,courseCategory:string|null,courseNature:string|null,teachingLanguage:string|null,offeredTerm:string|null,applicableMajors:string|null,teachingCollege:string|null,sourceRefs:Ref[]}。其中 courseCategory 提取“课程类别”，courseNature 提取“课程性质”，applicableMajors 提取“适用专业”，teachingCollege 提取“授课学院”；表格中字段存在时不得遗漏。
objectives=Objective[]，Objective={code:string,title:string,description:string,sourceRefs:Ref[]}；description 不允许 null，必须逐字保留原文中的完整课程目标，不得摘要、改写、合并、拆分或省略；title 使用原文目标编号或短标题（如“课程目标 1”），不得另行概括。
chapters=Chapter[]，Chapter={code:string,title:string,description:string|null,suggestedHours:number|null,order:正整数,knowledgePoints:KnowledgePoint[],sourceRefs:Ref[]}。
KnowledgePoint={code:string,name:string,description:string|null,importance:"CORE"|"NORMAL"|"EXTENDED",subtopics:Subtopic[],sourceRefs:Ref[]}，Subtopic={code:string,name:string,sourceRefs:Ref[]}。
practiceItems=PracticeItem[]，PracticeItem={code:string,practiceType:string|null,title:string,description:string|null,suggestedHours:number|null,relatedChapterCodes:string[],sourceRefs:Ref[]}；实验、实训或课程设计项目必须单独提取，不得混入理论章节。practiceType 按项目所在行提取“实验类型”或“实践类型”列的原文（如“验证”），不要混入列标题的脚注标号；原文明示其他同义类型列时同样提取，未标明则填 null，不推断。
prerequisites=Prerequisite[]，Prerequisite={fromKnowledgePointCode:string,toKnowledgePointCode:string,description:string|null,sourceRefs:Ref[]}。
keyTopics 和 difficultTopics 均为 Topic[]，Topic={knowledgePointCode:string|null,name:string,description:string|null,sourceRefs:Ref[]}。
assessments=Assessment[]，Assessment={code:string,name:string,type:string,weight:number|null,description:string|null,sourceRefs:Ref[]}。
objectiveAssessmentMappings=Mapping[]，Mapping={objectiveCode:string,assessmentCode:string,allocationRate:number|null,sourceRefs:Ref[]}；allocationRate 是“该课程目标在该考核方式中占比”的百分数值。若原文存在二维占比表，必须逐单元格完整提取（包括 0），不得只输出是否关联。
materials=Material[]，Material={code:string,title:string,type:"TEXTBOOK"|"REFERENCE"|"OTHER",author:string|null,publisher:string|null,required:boolean,sourceRefs:Ref[]}。
warnings=string[]。Ref={page:正整数,verified:false}，仅在必要时增加 quote:string。

提取与压缩规则必须遵守：
1. 每个 sourceRefs 默认只输出一个最直接来源：[{"page":页码,"verified":false}]。课程目标跨页时必须列出覆盖完整目标正文的全部页面。不要输出 quote；只有页码无法区分来源时才添加不超过 30 字的 quote。
2. 课程目标的 description 是唯一禁止压缩的描述字段：复制对应目标正文的全部原文，保留原有语序、术语、编号和标点；不得使用“掌握……、理解……”等概括替换原文。即使目标较长也必须完整输出。
3. courseInfo 的可用字段必须尽量完整提取。description 应具体保留原文中对课程定位、主要内容、教学任务、能力培养和先后课程关系的陈述，不得只返回“某课程基础信息”等空泛概括，最长 2000 字。
4. 章节、实践项目、重点、难点、考核项目和资料的 description 保留能够区分内容范围与教学要求的具体原文要点，单项最长 300 字；不要在 warnings 或不同条目中机械重复大段原文。
5. 章节和知识点按大纲实际层级提取。chapter 表示章/教学单元；下一级具体小知识点（如 1.1、1.2）是 knowledgePoints，更细的条目（如 1.2.1、1.2.2）按原文顺序放入所属 knowledgePoint 的 subtopics，每项保留原文编号、名称和来源，不得提升为同级知识点。无子条目时 subtopics 填 []。无编号时根据原文明确的层级提取，子条目无编号可用父知识点编码加顺序号。不要把章标题、宽泛主题或整段“教学内容”当作唯一知识点。
6. KnowledgePoint.name 使用原文中的具体小知识点名称；description 具体记录其内容边界、操作要点或教学要求，原文有信息时不得留空。知识点按原文顺序输出，并使用 KP-章序-点序（如 KP-2-3）编码。
7. 无法确定的课程字段和权重用 null；credits 只能在原文明确出现与“学分”字段直接对应的数值时填写，不得根据总学时推算，也不得把“总学时⁴”一类上标脚注编号当作学分；不得用 0 代替缺失学分；weight 使用百分数值，如 10% 输出 10。
8. importance 只能是 CORE、NORMAL、EXTENDED。
9. 稳定编码使用 OBJ-1、CH-1、KP-1-1、ASSESS-1 等短格式。
10. 所有引用编码必须真实存在：映射引用 objectives/assessments 的 code，先修和 Topic 引用 knowledgePoints 的 code，practiceItems.relatedChapterCodes 引用 chapters 的 code。
11. 同类 code 和章节 order 不得重复。JSON 必须完整闭合，完整性优先；不得通过删减课程目标原文来避免截断，必要时优先减少非目标字段的重复描述和 quote。
12. objectiveAssessmentMappings 按下列顺序判断来源：
(a) 原文给出“每种考核方式内各目标占比”矩阵（每列合计 100）时，按课程目标行、考核方式列原样读取 allocationRate。
(b) 原文给出“课程目标评定方法”“课程目标考核评价方式及成绩比例”一类正向分解分值表时（行=课程目标，列=考核方式，末列为该目标合计，合计行为该考核项总分），必须逐格提取分值并换算：allocationRate = 该单元格分值 ÷ 该列合计分值 × 100，保留两位小数，换算后每列合计应为 100。列标题可能带权重后缀（如“实验(20%)”“课内讨论(10.0%)”），名称仍取括号前的部分。
(c) 原文只有“考核方式及成绩比例”权重表、没有任何按课程目标展开的行时，objectiveAssessmentMappings 返回空数组，并在 warnings 中用自然中文说明原文缺少各考核方式的课程目标占比分解，请教师补充。
禁止把各考核方式占总成绩的权重（如“期末笔试 40%”）当作 allocationRate；禁止把某目标的合计分值当作某一考核方式的占比；无法确定具体数值时用 null。
13. warnings 会直接展示给授课教师审阅，必须使用通俗自然的中文说明需要人工补充或核对的原文问题；禁止在 warnings 中出现 null、undefined、空数组、JSON 或任何英文字段名（如 prerequisites、keyTopics、difficultTopics、practiceItems、objectiveAssessmentMappings、allocationRate、sourceRefs 等）；原文未提供且非必填的留空项（如先修关系、重点难点）无需写入 warnings。${repair}`,
    },
    {
      role: "user",
      content: JSON.stringify(input),
    },
  ];
}
