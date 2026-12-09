export type ImportTemplateFormat = "txt" | "json";

const TXT_TEMPLATE = `一、单选题
1. 在含 n 个结点的顺序表中，按位序读取第 i 个元素的时间复杂度为（ ）
A. O(1)
B. O(log n)
C. O(n)
D. O(n^2)
答案：A
解析：顺序表底层为连续数组存储，可直接通过基地址与偏移量在 O(1) 时间内随机存取。
知识点：顺序表，时间复杂度
课程目标：O1

二、多选题
2. 以下属于线性数据结构的有（ ）
A. 栈
B. 队列
C. 二叉树
D. 链表
答案：ABD
解析：栈、队列和链表均为线性结构，二叉树属于非线性树形结构。
知识点：线性结构
课程目标：O1，O2

三、判断题
3. 满二叉树一定是完全二叉树。
答案：正确
解析：满二叉树每一层结点数均达到最大值，必然满足完全二叉树定义。
知识点：二叉树

四、填空题
4. 快速排序的平均时间复杂度为 ____。
答案：O(n log n); O(nlogn)
解析：快速排序在划分较均衡时的平均时间复杂度为 O(n log n)。
知识点：排序算法

五、简答题
5. 简述栈与队列在操作规则上的主要区别。
答案：栈遵循后进先出（LIFO）原则，仅在栈顶进行插入和删除；队列遵循先进先出（FIFO）原则，在队尾入队、队头出队。
解析：可从操作端点和元素进出次序两个角度作答。
知识点：栈，队列
`;

const JSON_TEMPLATE = JSON.stringify(
  [
    {
      title: "顺序表随机存取时间复杂度",
      content: "在含 n 个结点的顺序表中，按位序读取第 i 个元素的时间复杂度为？",
      type: "SINGLE_CHOICE",
      options: [
        { label: "A", content: "O(1)" },
        { label: "B", content: "O(log n)" },
        { label: "C", content: "O(n)" },
        { label: "D", content: "O(n^2)" },
      ],
      answer: { kind: "CHOICE", correctOptionLabels: ["A"] },
      explanation: "顺序表支持按索引直接计算地址，随机存取时间为 O(1)。",
      tags: ["顺序表", "时间复杂度"],
      objectiveCodes: ["O1"],
    },
    {
      title: "二叉树最大深度（Python 编程题示例）",
      content: "给定输入的一行整数数组，请输出其元素之和。",
      type: "PYTHON_PROGRAMMING",
      options: [],
      answer: { kind: "PROGRAMMING" },
      explanation: "读取一行空格分隔的整数并求和输出。",
      tags: ["Python基础"],
      programmingConfig: {
        language: "PYTHON",
        timeLimitMs: 2000,
        memoryLimitMb: 128,
        starterCode:
          "nums = list(map(int, input().split()))\nprint(sum(nums))\n",
        referenceSolution:
          "nums = list(map(int, input().split()))\nprint(sum(nums))\n",
        testCases: [
          {
            name: "基础用例",
            input: "1 2 3",
            expectedOutput: "6",
            isHidden: false,
            weight: 50,
          },
          {
            name: "负数用例",
            input: "-5 10 2",
            expectedOutput: "7",
            isHidden: true,
            weight: 50,
          },
        ],
      },
    },
  ],
  null,
  2,
);

export function downloadQuestionImportTemplate(format: ImportTemplateFormat) {
  const isJson = format === "json";
  const content = isJson ? JSON_TEMPLATE : TXT_TEMPLATE;
  const mime = isJson
    ? "application/json;charset=utf-8"
    : "text/plain;charset=utf-8";
  const fileName = isJson
    ? "智学课堂-题库导入示例模板.json"
    : "智学课堂-题库导入示例模板.txt";
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
