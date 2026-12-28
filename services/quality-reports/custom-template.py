"""Bounded DOCX inspection and surgical filling; preserve untouched package parts.

模板适配策略（不假设固定版式，按语义区域识别）：

- TOKEN   `{{字段名}}` 占位符
- LABEL   封面/落款处的标签段落（如「学    院」），在标签后补写取值
- SECTION 以标题开头、后面跟着说明或示例文字的单元格（课程目标、成绩构成、
          课程总结、学生评价等），保留标题，替换说明段落
- CELL    空白表格单元格（含「标题在上、空格在下」的竖排表）
- TABLE   结构化的数据表（成绩分布、课程目标达成），按行重建数据行
- FIGURE  「图N …」图注、（可附图）占位：按本次数据重绘图表，替换模板里的旧图，
          因为模板多半是上一届的成品报告，旧图与本班数据不一致。
"""
import base64
import json
import os
import re
import shutil
import sys
import tempfile
import unicodedata
import zipfile
from copy import deepcopy
from lxml import etree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from chart_render import (  # noqa: E402
    comparison_charts,
    image_size,
    render_spec,
)

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
XML_SPACE = "{http://www.w3.org/XML/1998/namespace}space"
TOKEN = re.compile(r"\{\{\s*([^{}\r\n]{1,100}?)\s*\}\}")
HEADING = re.compile(r"^\s*(（[一二三四五六七八九十]+）|\d+[.、]|附件|图\s*\d)")
OUTCOME = re.compile(r"课程目标\s*([0-9]+|[一二三四五六七八九十]+)\s*达成情况分析")
NUMERIC = re.compile(r"^[\s\d.%％\-—－/、:：]*$")
CAPTION = re.compile(r"^\s*图\s*(\d+)")
PLACEHOLDER = re.compile(r"[（(]\s*(?:可|请)?附?图(?:表)?\s*[）)]|可附图表|请插入图|此处附图")
# 「本年度与2024对比」这类图没有历史数据可算，既不重绘也不动模板原图。
CAPTION_SKIP = ("对比", "年度", "同比", "环比")
WP = "{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}"
R_EMBED = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed"
IMAGE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"
EMU_PER_INCH = 914400
DEFAULT_FIGURE_WIDTH = int(4.5 * EMU_PER_INCH)


# 封面与落款的标签段落：文字本身就是字段名，取值写在标签之后。
LABELS = {
    "学院": "college",
    "专业": "major",
    "年级": "gradeYear",
    "班级": "classroomName",
    "教学班": "classroomName",
    "课程名称": "courseName",
    "授课教师": "teacherName",
    "教师姓名": "teacherName",
    "学期": "term",
    "学分": "credits",
    "学生人数": "participantCount",
    "课程性质": "courseNature",
}

# 正文章节：命中关键词后，保留标题、替换其后的说明/示例段落。
# (关键词, 字段, 排除词) —— 排除词用于避免「课程目标」误命中「课程目标达成情况」。
SECTIONS = [
    ("课程总评成绩构成", "gradeComposition", ()),
    ("总评成绩构成", "gradeComposition", ()),
    ("成绩构成及分布", "gradeComposition", ()),
    ("课程总结", "courseSummary", ()),
    ("持续改进举措", "improvementMeasures", ()),
    ("改进措施", "improvementMeasures", ()),
    ("学生评价", "studentEvaluation", ()),
    ("成绩分析", "gradeAnalysis", ()),
    ("课程目标", "objectiveLabels", ("达成", "分析", "定量", "统计")),
]


def load(path):
    archive = zipfile.ZipFile(path)
    infos = archive.infolist()
    if len(infos) > 2000 or sum(i.file_size for i in infos) > 32 * 1024 * 1024:
        raise ValueError("模板解压后过大")
    names = [i.filename for i in infos]
    if len(set(names)) != len(names) or not {"[Content_Types].xml", "word/document.xml"}.issubset(names):
        raise ValueError("不是有效的 DOCX 模板")
    parts = {}
    roots = {}
    for info in infos:
        name = info.filename
        if info.flag_bits & 1 or ".." in name.split("/") or name.startswith(("/", "\\")) or "\\" in name:
            raise ValueError("模板包含不安全的压缩条目")
        if any(s in name.lower() for s in ("vbaproject", "embeddings/", "activex/")):
            raise ValueError("模板不能包含宏、嵌入对象或控件")
        if info.file_size > 10 * 1024 * 1024:
            raise ValueError("模板内部文件过大")
        data = archive.read(info)
        parts[name] = data
        if name.endswith((".xml", ".rels")):
            if b"<!DOCTYPE" in data.upper() or b"<!ENTITY" in data.upper():
                raise ValueError("模板包含不安全的 XML 声明")
            root = etree.fromstring(data, etree.XMLParser(resolve_entities=False, no_network=True))
            if name.endswith(".rels") and any(e.get("TargetMode") == "External" for e in root):
                if name.startswith("word/charts/"):
                    raise ValueError("模板中的图表链接到外部数据源，请断开图表链接或将该图表替换为图片后重新上传")
                raise ValueError("请移除模板中的外部链接或外部图片后上传")
            if name == "word/document.xml" or re.fullmatch(r"word/(header|footer)\d+\.xml", name):
                if root.findall(".//" + W + "altChunk"):
                    raise ValueError("不支持外部内容块")
                roots[name] = root
    if roots["word/document.xml"].tag != W + "document":
        raise ValueError("缺少 Word 正文")
    return parts, roots


def norm(value):
    value = unicodedata.normalize("NFKC", value or "")
    return re.sub(r"[\s、，,：:（）()_\-—－.]", "", value).lower()


def text(element):
    return "".join(t.text or "" for t in element.iter(W + "t"))


def row_cells(row):
    return [item for item in row if item.tag == W + "tc"]


def table_rows(table):
    return [item for item in table if item.tag == W + "tr"]


def inside_table(element):
    node = element.getparent()
    while node is not None:
        if node.tag == W + "tbl":
            return True
        node = node.getparent()
    return False


def set_paragraph_text(paragraph, value):
    """替换段落文字，保留首个 run 的字体设置。"""
    runs = paragraph.findall(W + "r")
    properties = None
    for run_node in runs:
        if run_node.find(W + "rPr") is not None:
            properties = deepcopy(run_node.find(W + "rPr"))
            break
    for child in list(paragraph):
        if child.tag in (W + "r", W + "hyperlink"):
            paragraph.remove(child)
    run_node = etree.SubElement(paragraph, W + "r")
    if properties is not None:
        run_node.append(properties)
    node = etree.SubElement(run_node, W + "t")
    node.text = value
    node.set(XML_SPACE, "preserve")


def append_paragraph_after(paragraph, template):
    clone = deepcopy(template)
    paragraph.addnext(clone)
    return clone


def write_cell_text(cell, value):
    paragraphs = [item for item in cell if item.tag == W + "p"]
    paragraph = paragraphs[0] if paragraphs else etree.SubElement(cell, W + "p")
    set_paragraph_text(paragraph, value)
    for extra in paragraphs[1:]:
        cell.remove(extra)
    return paragraph


def cell_of(paragraph):
    node = paragraph.getparent()
    while node is not None and node.tag != W + "tc":
        node = node.getparent()
    return node


def upper_cell_label(cell):
    """取同一列上一行的文字，覆盖「标题在上、填写格在下」的表格版式。"""
    row = cell.getparent()
    if row is None or row.getparent() is None:
        return ""
    rows = table_rows(row.getparent())
    cells = row_cells(row)
    try:
        index, position = rows.index(row), cells.index(cell)
    except ValueError:
        return ""
    if index == 0:
        return ""
    above = row_cells(rows[index - 1])
    return text(above[position]).strip() if position < len(above) else ""


def adjacent_label(cell):
    """竖排封面表：单个空白格紧邻「课程名称」这类标签表或标签段落。"""
    row = cell.getparent()
    table = row.getparent() if row is not None else None
    if table is None or table.tag != W + "tbl":
        return ""
    if len(table_rows(table)) != 1 or len(row_cells(row)) != 1:
        return ""
    # 先看后一个：封面「课程名称」表在上、取值格在下；再看前一个：取值格在上、
    # 「教师姓名」表在下。两种竖排写法都覆盖。
    for step in (1, -1):
        node = table.getnext() if step > 0 else table.getprevious()
        while node is not None:
            if node.tag in (W + "tbl", W + "p"):
                value = text(node).strip()
                if value:
                    if norm(value) in LABELS:
                        return value
                    break
            node = node.getnext() if step > 0 else node.getprevious()
    return ""


def manual_table(table):
    """手填表（听课记录、签字栏）：首列标签重复且大面积留白，交给人工。"""
    rows = table_rows(table)
    if len(rows) < 3:
        return False
    firsts = [norm(text(row_cells(row)[0])) for row in rows if row_cells(row)]
    if len(firsts) == len(set(firsts)):
        return False
    cells = list(table.iter(W + "tc"))
    empty = sum(1 for cell in cells if not text(cell).strip())
    return empty * 2 >= len(cells)


def previous_label(cell):
    row = cell.getparent()
    siblings = row_cells(row)
    index = siblings.index(cell)
    label = text(siblings[index - 1]).strip() if index else ""
    if label:
        return label
    return upper_cell_label(cell) or adjacent_label(cell)


def is_empty_cell(cell):
    return not text(cell).strip() and cell.find(".//" + W + "tbl") is None


def is_continuation(cell):
    properties = cell.find(W + "tcPr")
    merge = properties.find(W + "vMerge") if properties is not None else None
    return merge is not None and (merge.get(W + "val") or "continue") != "restart"


def grid_span(cell):
    properties = cell.find(W + "tcPr")
    node = properties.find(W + "gridSpan") if properties is not None else None
    try:
        return max(1, int(node.get(W + "val"))) if node is not None else 1
    except (TypeError, ValueError):
        return 1


def cell_at(row, column):
    """按逻辑列号取单元格。

    合并单元格（gridSpan）让同一逻辑列在不同行的 tc 下标不一致，
    直接用 tc 下标会把数据写到表头上，必须先展开再定位。
    """
    position = 0
    for cell in row_cells(row):
        span = grid_span(cell)
        if position <= column < position + span:
            return cell
        position += span
    return None


def logical_position(table, keyword):
    plain = norm(keyword)
    for row in table_rows(table):
        position = 0
        for cell in row_cells(row):
            if norm(text(cell)).startswith(plain):
                return position
            position += grid_span(cell)
    return -1


DISTRIBUTION_HEADERS = ("分段", "分数段", "成绩分段")


def classify_table(table):
    """按内容判断表类型；含嵌套表的容器表交给子表处理。"""
    if table.find(".//" + W + "tbl") is not None:
        return None
    labels = [norm(cell_text) for cell_text in (text(cell).strip() for cell in table.iter(W + "tc"))]
    if any(value.startswith("达成度") for value in labels) and any("课程目标" in value for value in labels):
        return "attainment"
    if any(value in DISTRIBUTION_HEADERS for value in labels):
        return "distribution"
    return None


def match_component(label, columns):
    """模板列名（如「平时表现（总分100）」）与报告考核方式名称对齐。"""
    plain = norm(label)
    if not plain:
        return None
    best = None
    for column in columns:
        key = norm(column.get("name") or "")
        if key and (key in plain or plain in key):
            if best is None or len(key) > len(best[0]):
                best = (key, column.get("code"))
    return best[1] if best else None


def component_columns(table, columns):
    """返回 {考核方式代码: 逻辑列号}，以模板「考核方式」行为准。"""
    for row in table_rows(table):
        cells = row_cells(row)
        if len(cells) < 2 or norm(text(cells[1])) != "考核方式":
            continue
        found = {}
        position = 0
        for cell in cells:
            if position >= 2:
                code = match_component(text(cell), columns)
                if code:
                    found.setdefault(code, position)
            position += grid_span(cell)
        return found
    return {}


def writable(cell):
    return cell is not None and not is_continuation(cell)


def merge_text(value):
    if value is None or value == "":
        return "—"
    return str(value)


def match_section(heading):
    plain = norm(heading)
    best = None
    for keyword, field, excludes in SECTIONS:
        key = norm(keyword)
        if key in plain and not any(norm(word) in plain for word in excludes):
            if best is None or len(key) > len(best[0]):
                best = (key, field)
    return best[1] if best else None


def inside_any(element, containers):
    node = element.getparent()
    while node is not None:
        if node in containers:
            return True
        node = node.getparent()
    return False


def discover(roots):
    slots, targets = [], {}
    for name, root in roots.items():
        for pi, paragraph in enumerate(root.iter(W + "p")):
            for ti, match in enumerate(TOKEN.finditer(text(paragraph))):
                key = f"{name}:p{pi}:t{ti}"
                slots.append({"id": key, "label": match.group(1).strip(), "kind": "TOKEN"})
                targets[key] = ("token", (paragraph, match.start(), match.end()))

        # 结构化数据表：整表重建数据行，避免模板里的示例数字被当成结果。
        structured = set()
        for ti, table in enumerate(root.iter(W + "tbl")):
            kind = classify_table(table)
            if kind is None:
                continue
            structured.add(table)
            key = f"{name}:tbl{ti}"
            caption = (
                "成绩分布表（按分数段自动生成）"
                if kind == "distribution"
                else "课程目标达成度表（按目标自动生成）"
            )
            slots.append({"id": key, "label": caption, "kind": "TABLE"})
            targets[key] = ("table", (table, kind))

        # 封面标签段落：文字就是字段名的独立段落。
        for pi, paragraph in enumerate(root.iter(W + "p")):
            if inside_table(paragraph):
                continue
            plain = norm(text(paragraph))
            field = LABELS.get(plain)
            if not field:
                continue
            key = f"{name}:l{pi}"
            slots.append({"id": key, "label": f"{text(paragraph).strip()}（封面标签）", "kind": "LABEL"})
            targets[key] = ("label", paragraph)

        # 「课程目标N达成情况分析：」逐目标段落，按目标分别填写分析文字。
        for pi, paragraph in enumerate(root.iter(W + "p")):
            match = OUTCOME.search(text(paragraph))
            if not match:
                continue
            key = f"{name}:o{pi}"
            slots.append(
                {
                    "id": key,
                    "label": f"课程目标{match.group(1)}达成情况分析（按目标自动填写）",
                    "kind": "OUTCOME",
                }
            )
            targets[key] = ("outcome", (paragraph, match.group(1), pi))

        for ci, cell in enumerate(root.iter(W + "tc")):
            if inside_any(cell, structured):
                continue
            paragraphs = [item for item in cell if item.tag == W + "p"]
            filled = [item for item in paragraphs if text(item).strip()]
            if filled:
                # 一个单元格可能容纳多节（课程总结 + 持续改进措施），逐节建槽位。
                # 只认「小标题」段落：首段或形如「1.」「（一）」，避免把示例条目
                # （如「（2）课程考核方式是否与课程目标对应」）当成正文位置。
                if len(paragraphs) < 2 or cell.findall(".//" + W + "drawing"):
                    continue
                for pi, paragraph in enumerate(paragraphs):
                    if pi and not HEADING.match(text(paragraph)):
                        continue
                    field = match_section(text(paragraph))
                    if not field:
                        continue
                    key = f"{name}:s{ci}z{pi}"
                    label = text(paragraph).strip()[:60]
                    slots.append({"id": key, "label": f"{label}（正文段落）", "kind": "SECTION"})
                    targets[key] = ("section", (cell, paragraph, field))
                continue
            if is_continuation(cell):
                continue
            parent = cell.getparent()
            if manual_table(parent.getparent()):
                continue
            label = previous_label(cell)
            key = f"{name}:c{ci}"
            slots.append({"id": key, "label": (label[:250] or "空白表格单元格") + f"（位置 {ci + 1}）", "kind": "CELL"})
            targets[key] = ("cell", cell)
    if len(slots) > 200:
        raise ValueError("模板需包含 1 至 200 个可填写位置（占位符、标签段落、说明段落或表格单元格）")
    # 只有图位的模板（图注、（可附图））同样能生成：图按本次数据重绘，
    # 文字位置为 0 不代表模板不可用。
    if not slots and not any(figure_anchors(root) for root in roots.values()):
        raise ValueError("模板需包含 1 至 200 个可填写位置（占位符、标签段落、说明段落或表格单元格）")
    return slots, targets


def replace_span(paragraph, start, end, replacement):
    offset = 0
    for node in list(paragraph.iter(W + "t")):
        value = node.text or ""
        stop = offset + len(value)
        if stop > start and offset < end:
            left, right = max(0, start - offset), min(len(value), end - offset)
            insert = replacement if offset <= start < stop else ""
            node.text = value[:left] + insert + value[right:]
            node.set(XML_SPACE, "preserve")
        offset = stop


def line_breaks(root):
    for node in list(root.iter(W + "t")):
        if "\n" not in (node.text or ""):
            continue
        pieces = node.text.split("\n")
        node.text = pieces[0]
        parent, previous = node.getparent(), node
        for piece in pieces[1:]:
            br, new = etree.Element(W + "br"), deepcopy(node)
            new.text = piece
            parent.insert(parent.index(previous) + 1, br)
            parent.insert(parent.index(br) + 1, new)
            previous = new


def value_text(fields, field):
    value = fields.get(field)
    if value is None:
        return ""
    if isinstance(value, list):
        return "\n".join(str(item) for item in value if str(item).strip())
    return str(value)


def fill_section(cell, heading, _field, fields_value):
    paragraphs = [item for item in cell if item.tag == W + "p"]
    index = paragraphs.index(heading)
    cursor = index + 1 if HEADING.match(text(heading)) else index
    block = []
    for paragraph in paragraphs[cursor:]:
        if text(paragraph).strip() and HEADING.match(text(paragraph)):
            break
        block.append(paragraph)
    filled = [item for item in block if text(item).strip()]
    if filled:
        set_paragraph_text(filled[0], fields_value)
        for extra in filled[1:]:
            if extra.getparent() is cell:
                cell.remove(extra)
        return filled[0]
    if block:
        # 模板只留了空行（如「2.持续改进措施」），把内容写进第一行，其余保留作行距。
        set_paragraph_text(block[0], fields_value)
        return block[0]
    clone = append_paragraph_after(heading, heading)
    set_paragraph_text(clone, fields_value)
    return clone


def fill_outcome(paragraph, fields_value):
    """「课程目标N达成情况分析：」标题保留，分析文字另起一段。"""
    clone = append_paragraph_after(paragraph, paragraph)
    set_paragraph_text(clone, fields_value)
    return clone


def fill_distribution(table, payload):
    """Replace the whole distribution so example labels and counts cannot survive."""
    labels = [str(item) for item in payload["labels"]]
    counts = [str(item) for item in payload["counts"]]
    ratios = [str(item) for item in payload["ratios"]]
    if not labels or len(labels) != len(counts) or len(labels) != len(ratios):
        raise ValueError("Invalid grade distribution payload")

    rows = table_rows(table)
    by_label = {}
    for row in rows:
        cells = row_cells(row)
        if cells:
            label = norm(text(cells[0]))
            by_label.setdefault("分段" if label in DISTRIBUTION_HEADERS else label, row)

    matched = [by_label.get(key) for key in ("分段", "人数", "比例")]
    compact = all(
        row is not None and len(row_cells(row)) == 2 and writable(row_cells(row)[1])
        for row in matched
    )
    data = [("分段", labels), ("人数", counts), ("比例", ratios)]
    values = [[key, "\n".join(items)] if compact else [key, *items] for key, items in data]
    preserve_layout = all(
        row is not None
        and len(row_cells(row)) == len(items)
        and all(writable(cell) for cell in row_cells(row))
        for row, items in zip(matched, values)
    )
    for row in rows:
        table.remove(row)
    if not preserve_layout:
        grid = table.find(W + "tblGrid")
        if grid is not None:
            table.remove(grid)
        grid = etree.SubElement(table, W + "tblGrid")
        for _ in values[0]:
            etree.SubElement(grid, W + "gridCol")

    for original, items in zip(matched, values):
        row = original if preserve_layout else etree.Element(W + "tr")
        if not preserve_layout:
            for _ in items:
                etree.SubElement(row, W + "tc")
        for cell, value in zip(row_cells(row), items):
            write_cell_text(cell, value)
        table.append(row)


def attainment_pairs(table):
    """成对版式：每个课程目标占「平均分 / 总分」两行。"""
    rows = table_rows(table)
    pairs = []
    for index, row in enumerate(rows):
        cells = row_cells(row)
        if len(cells) < 2 or norm(text(cells[1])) != "平均分" or index + 1 >= len(rows):
            continue
        following = rows[index + 1]
        if norm(text(row_cells(following)[1])) != "总分":
            continue
        pairs.append((row, following))
    return pairs


def objective_rows(table):
    """单行版式：每个课程目标一行，第二列是「权重」。"""
    return [
        row
        for row in table_rows(table)
        if len(row_cells(row)) > 1
        and norm(text(row_cells(row)[1])) == "权重"
        and norm(text(row_cells(row)[0])) not in ("", "课程目标")
    ]


def fill_attainment(table, payload):
    columns = payload.get("columns") or []
    outcomes = payload.get("rows") or []
    slots = component_columns(table, columns)
    averages = logical_position(table, "加权平均分")
    totals = logical_position(table, "加权总分")
    ratios = logical_position(table, "达成度")
    pairs = attainment_pairs(table)
    if pairs:
        fill_paired(table, pairs, columns, slots, outcomes, averages, totals, ratios)
    else:
        fill_single(table, slots, outcomes, averages, totals, ratios)


def fill_paired(table, pairs, columns, slots, outcomes, averages, totals, ratios):
    weight_row = None
    for row in table_rows(table):
        cells = row_cells(row)
        if len(cells) > 1 and norm(text(cells[1])) == "权重" and norm(text(cells[0])) in ("", "课程目标"):
            weight_row = row
    if weight_row is not None:
        for column in columns:
            position = slots.get(column.get("code"))
            weight = column.get("weight")
            if position is None or weight is None:
                continue
            cell = cell_at(weight_row, position)
            if writable(cell):
                write_cell_text(cell, f"{round(float(weight) * 100, 1):g}%")
    while len(pairs) < len(outcomes):
        first, second = deepcopy(pairs[0][0]), deepcopy(pairs[0][1])
        table.append(first)
        table.append(second)
        pairs.append((first, second))
    while len(pairs) > len(outcomes):
        first, second = pairs.pop()
        table.remove(first)
        table.remove(second)
    for (average_row, total_row), item in zip(pairs, outcomes):
        head = row_cells(average_row)[0]
        if writable(head):
            write_cell_text(head, str(item.get("objective", "")))
        means, maximums = item.get("componentMeans") or {}, item.get("componentMaximums") or {}
        for code, position in slots.items():
            cell = cell_at(average_row, position)
            if writable(cell):
                write_cell_text(cell, merge_text(means.get(code)))
            cell = cell_at(total_row, position)
            if writable(cell):
                write_cell_text(cell, merge_text(maximums.get(code, "100")))
        for position, key in ((averages, "average"), (totals, "total"), (ratios, "attainment")):
            cell = cell_at(average_row, position) if position >= 0 else None
            if writable(cell):
                write_cell_text(cell, str(item.get(key) or ""))


def fill_single(table, slots, outcomes, averages, totals, ratios):
    rows = objective_rows(table)
    if not rows:
        return
    while len(rows) < len(outcomes):
        clone = deepcopy(rows[0])
        table.append(clone)
        rows.append(clone)
    while len(rows) > len(outcomes):
        table.remove(rows.pop())
    for row, item in zip(rows, outcomes):
        cells = row_cells(row)
        if writable(cells[0]):
            write_cell_text(cells[0], str(item.get("objective", "")))
        allocations = item.get("allocations") or {}
        for code, position in slots.items():
            cell = cell_at(row, position)
            if writable(cell):
                write_cell_text(cell, merge_text(allocations.get(code)))
        for position, key in ((averages, "average"), (totals, "total"), (ratios, "attainment")):
            cell = cell_at(row, position) if position >= 0 else None
            if writable(cell):
                write_cell_text(cell, str(item.get(key) or ""))


# --------------------------------------------------------------- 图表重绘
# 模板多半是上一届的成品报告，里面的图是当初的数据。这里按本次统计重画，
# 尺寸沿用模板原图的宽度，保证版式不变但数据是这一届的。


def chart_plan(payload):
    """图表清单：成绩分布 → 目标达成度对照 → 逐目标个体分布。"""
    charts = payload.get("charts") or {}
    outcomes = []
    for index, item in enumerate(charts.get("outcomes") or []):
        attainment, scores, threshold = (
            item.get("attainment"),
            item.get("scores"),
            item.get("threshold"),
        )
        if attainment is None or not scores or threshold is None:
            continue
        outcomes.append(
            {
                "kind": "outcome",
                "code": item.get("code"),
                "label": str(item.get("label") or index + 1),
                "match": str(item.get("match") or ""),
                "attainment": float(attainment),
                "survey": item.get("survey"),
                "scores": scores,
                "threshold": threshold,
            }
        )
    plan = []
    distribution = charts.get("distribution") or []
    if distribution:
        plan.append({"kind": "distribution", "items": distribution})
    if outcomes:
        plan.append(
            {
                "kind": "summary",
                "items": [
                    {
                        "code": item["code"],
                        "label": item["label"],
                        "attainmentIndex": item["attainment"],
                        "surveyNormalized": item["survey"],
                    }
                    for item in outcomes
                ],
            }
        )
    plan.extend(outcomes)
    return plan


def labels_of(plan):
    return {str(chart["code"]): chart["label"] for chart in plan if chart["kind"] == "outcome"}


def histogram(scores):
    """个体达成度按 0.2 分档统计：模板图是柱状/条形时用它，而不是画散点。"""
    bands = [(0.0, 0.2), (0.2, 0.4), (0.4, 0.6), (0.6, 0.8), (0.8, 1.01)]
    counts = [0] * len(bands)
    for value in scores:
        number = float(value)
        if abs(number) > 1.5:
            number /= 100
        for index, (low, high) in enumerate(bands):
            if low <= number < high:
                counts[index] += 1
                break
    names = [f"{low:.1f}-{min(high, 1.0):.1f}" for low, high in bands]
    return names, counts


def spec_of(chart, kind, labels):
    """把数据集按目标图表类型组织成渲染规格。"""
    if chart["kind"] == "distribution":
        items = chart["items"]
        spec = {
            "type": kind,
            "categories": [str(item.get("label")) for item in items],
            "series": [{"name": "人数", "values": [float(item.get("count") or 0) for item in items]}],
        }
        if kind in ("pie", "donut"):
            spec["value_labels"] = [str(item.get("ratio") or "") for item in items]
        return spec
    if chart["kind"] == "summary":
        items = chart["items"]
        series = [
            {
                "name": "达成度计算值",
                "values": [float(item["attainmentIndex"]) for item in items],
            }
        ]
        if any(item.get("surveyNormalized") is not None for item in items):
            series.append(
                {
                    "name": "学生问卷调查值",
                    "values": [float(item.get("surveyNormalized") or 0) for item in items],
                }
            )
        return {
            "type": kind,
            "categories": [f"目标{item['label']}" for item in items],
            "series": series,
            "percent": True,
        }
    scores = chart["scores"]
    if kind in ("bar", "hbar", "pie", "donut"):
        names, counts = histogram(scores)
        return {
            "type": kind,
            "categories": names,
            "series": [{"name": "人数", "values": counts}],
        }
    if kind == "line":
        values = [float(value) for value in scores]
        values = [value / 100 if abs(value) > 1.5 else value for value in values]
        return {
            "type": "line",
            "categories": [str(index + 1) for index in range(len(values))],
            "series": [{"name": "达成度", "values": values}],
            "percent": True,
            "threshold": float(chart["threshold"]),
        }
    return {
        "type": "scatter",
        "code": chart["code"],
        "scores": chart["scores"],
        "threshold": chart["threshold"],
        "label_fn": lambda code: labels.get(str(code), str(code)),
    }


# 每种数据集能接受的图表形式：模板画饼图就给饼图，但不能把「达成度」硬凑成饼图。
ALLOWED_TYPES = {
    "distribution": ("bar", "hbar", "pie", "donut", "line"),
    "summary": ("grouped_bar", "bar", "hbar", "radar", "line"),
    "outcome": ("scatter", "line", "bar", "hbar", "pie"),
}
DEFAULT_TYPES = {"distribution": "bar", "summary": "grouped_bar", "outcome": "scatter"}
TYPE_HINTS = (
    ("donut", ("环形",)),
    ("pie", ("饼状", "饼图", "扇形", "占比")),
    ("radar", ("雷达", "五维")),
    ("line", ("折线", "趋势", "曲线")),
    ("hbar", ("条形", "横向")),
    ("scatter", ("散点", "个体", "逐人")),
    ("grouped_bar", ("对照", "自评")),
    ("bar", ("柱状", "柱形", "直方")),
)


def hint_type(text_value):
    plain = norm(text_value)
    for name, words in TYPE_HINTS:
        if any(norm(word) in plain for word in words):
            return name
    return None


def pick_type(chart, override, caption):
    allowed = ALLOWED_TYPES[chart["kind"]]
    for candidate in (override, hint_type(caption)):
        if candidate and candidate in allowed:
            return candidate
    if chart["kind"] == "outcome" and override == "scatter":
        return "scatter"
    return DEFAULT_TYPES[chart["kind"]]


def render_chart(chart, kind, labels, work_dir, index):
    path = os.path.join(work_dir, f"qr-figure-{index}.png")
    try:
        render_spec(spec_of(chart, kind, labels), path)
        return path
    except Exception as error:  # 例如只有两个维度的雷达图：退回该数据集的默认形式
        fallback = DEFAULT_TYPES[chart["kind"]]
        if kind == fallback:
            raise
        print(f"chart type {kind} failed ({error}), fallback to {fallback}", file=sys.stderr)
        render_spec(spec_of(chart, fallback, labels), path)
        return path


def figure_types(payload):
    """AI 识图结果：模板第 N 个图位原来是哪种图表。取不到就用关键词兜底。"""
    result = {}
    for item in (payload.get("charts") or {}).get("figures") or []:
        try:
            index = int(item.get("index"))
        except (TypeError, ValueError):
            continue
        kind = str(item.get("type") or "").strip().lower()
        if kind in {name for name, _ in TYPE_HINTS}:
            result[index] = kind
    return result



PPR_ORDER = [
    "pStyle", "keepNext", "keepLines", "pageBreakBefore", "framePr", "widowControl",
    "numPr", "suppressLineNumbers", "pBdr", "shd", "tabs", "suppressAutoHyphens",
    "kinsoku", "wordWrap", "overflowPunct", "topLinePunct", "autoSpaceDE",
    "autoSpaceDN", "bidi", "adjustRightInd", "snapToGrid", "spacing", "ind",
    "contextualSpacing", "mirrorIndents", "suppressOverlap", "jc", "textDirection",
    "textAlignment", "textboxTightWrap", "outlineLvl", "divId", "cnfStyle", "rPr",
    "sectPr", "pPrChange",
]


def _rank(element):
    name = etree.QName(element).localname
    return PPR_ORDER.index(name) if name in PPR_ORDER else len(PPR_ORDER)


def set_ppr_child(properties, element):
    """按 CT_PPr 的元素顺序插入，避免 jc 落到 rPr 之后让 Word 报修复。"""
    rank = _rank(element)
    for child in properties:
        if _rank(child) > rank:
            child.addprevious(element)
            return
    properties.append(element)


def center(paragraph):
    properties = paragraph.find(W + "pPr")
    if properties is None:
        properties = etree.Element(W + "pPr")
        paragraph.insert(0, properties)
    node = properties.find(W + "jc")
    if node is None:
        node = etree.Element(W + "jc")
        set_ppr_child(properties, node)
    node.set(W + "val", "center")


def drawing_run(rid, cx, cy, index):
    """构造内联图片 run；显式声明命名空间，lxml 不会产出 ns0 这类前缀。"""
    xml = (
        '<w:r xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
        ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"'
        ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
        ' xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
        ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">'
        f'<wp:extent cx="{cx}" cy="{cy}"/>'
        f'<wp:docPr id="{900 + index}" name="图表{index}"/>'
        '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>'
        '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
        f'<pic:pic><pic:nvPicPr><pic:cNvPr id="{index}" name="figure{index}.png"/><pic:cNvPicPr/></pic:nvPicPr>'
        f'<pic:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
        f'<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>'
        "</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>"
    )
    return etree.fromstring(xml.encode("utf-8"))


def picture_paragraph(rid, cx, cy, index, like=None):
    paragraph = etree.Element(W + "p")
    if like is not None:
        properties = like.find(W + "pPr")
        if properties is not None:
            paragraph.append(deepcopy(properties))
    center(paragraph)
    paragraph.append(drawing_run(rid, cx, cy, index))
    return paragraph


def extent_of(paragraph):
    node = paragraph.find(".//" + WP + "extent")
    if node is None:
        return None
    try:
        return int(node.get("cx")), int(node.get("cy"))
    except (TypeError, ValueError):
        return None


def previous_picture(paragraph):
    """图注上方那张图：只跨过空段落，遇到正文就停，避免误改上一节的图。"""
    node = paragraph.getprevious()
    while node is not None:
        if node.tag == W + "p":
            drawings = node.findall(".//" + W + "drawing")
            if len(drawings) == 1 and not text(node).strip():
                return node
            if text(node).strip():
                return None
        elif node.tag == W + "tc" or node.tag == W + "tr":
            return None
        node = node.getprevious()
    return None


def replace_with_picture(paragraph, rid, cx, cy, index):
    for child in list(paragraph):
        if child.tag != W + "pPr":
            paragraph.remove(child)
    center(paragraph)
    paragraph.append(drawing_run(rid, cx, cy, index))


def add_media(parts, data, index):
    name = f"word/media/qr-figure-{index}.png"
    attempt = index
    while name in parts:
        attempt += 500
        name = f"word/media/qr-figure-{attempt}.png"
    parts[name] = data
    return name


def add_image_relationship(parts, target):
    name = "word/_rels/document.xml.rels"
    if name not in parts:
        raise ValueError("模板缺少关系文件，无法插入图表")
    root = etree.fromstring(parts[name])
    used = {rel.get("Id") for rel in root}
    counter = 1
    while f"rIdQR{counter}" in used:
        counter += 1
    rid = f"rIdQR{counter}"
    node = etree.SubElement(
        root, "{http://schemas.openxmlformats.org/package/2006/relationships}Relationship"
    )
    node.set("Id", rid)
    node.set("Type", IMAGE_REL)
    node.set("Target", target[len("word/") :] if target.startswith("word/") else target)
    parts[name] = etree.tostring(
        root, xml_declaration=True, encoding="UTF-8", standalone=True
    )
    return rid


def ensure_png_default(parts):
    name = "[Content_Types].xml"
    if name not in parts:
        return
    root = etree.fromstring(parts[name])
    ns = "{http://schemas.openxmlformats.org/package/2006/content-types}"
    for node in root.iter(ns + "Default"):
        if (node.get("Extension") or "").lower() == "png":
            return
    # Default 必须排在 Override 之前，否则 Word 会判定包结构非法。
    node = etree.Element(ns + "Default")
    node.set("Extension", "png")
    node.set("ContentType", "image/png")
    root.insert(0, node)
    parts[name] = etree.tostring(
        root, xml_declaration=True, encoding="UTF-8", standalone=True
    )


def nearby_text(paragraph, limit=400):
    cell = cell_of(paragraph)
    if cell is not None:
        value = text(cell).strip()
        if value:
            return value[:limit]
    pieces, node = [], paragraph.getprevious()
    while node is not None and len(pieces) < 3:
        if node.tag == W + "p":
            pieces.append(text(node))
            if pieces[-1].strip():
                break
        node = node.getprevious()
    return "".join(reversed(pieces))[:limit]


def figure_anchors(root):
    anchors = []
    for paragraph in root.iter(W + "p"):
        plain = text(paragraph).strip()
        match = CAPTION.match(plain)
        if match:
            anchors.append(
                {"kind": "caption", "paragraph": paragraph, "number": int(match.group(1)), "text": plain}
            )
        elif PLACEHOLDER.search(plain):
            anchors.append({"kind": "placeholder", "paragraph": paragraph, "text": plain})
    return anchors


def figure_manifest(parts, roots):
    """导出图位清单（图注 + 原图缩略图），供 AI 判断每个图位原来是哪种图表。"""
    from io import BytesIO

    from PIL import Image

    root = roots.get("word/document.xml")
    if root is None:
        return {"figures": []}
    relationships = {}
    if "word/_rels/document.xml.rels" in parts:
        for rel in etree.fromstring(parts["word/_rels/document.xml.rels"]):
            relationships[rel.get("Id")] = rel.get("Target")
    figures = []
    for index, anchor in enumerate(figure_anchors(root), start=1):
        entry = {
            "index": index,
            "kind": anchor["kind"],
            "caption": anchor["text"][:120],
            "context": re.sub(r"\s+", " ", nearby_text(anchor["paragraph"], 160)),
            "image": None,
        }
        holder = anchor["paragraph"]
        if anchor["kind"] == "caption":
            holder = previous_picture(anchor["paragraph"])
            if holder is None:
                holder = previous_any_picture(anchor["paragraph"])
        blip = holder.find(".//{http://schemas.openxmlformats.org/drawingml/2006/main}blip") if holder is not None else None
        target = relationships.get(blip.get(R_EMBED)) if blip is not None else None
        data = parts.get("word/" + target) if target else None
        if data:
            try:
                image = Image.open(BytesIO(data)).convert("RGB")
                if image.width > 520:
                    image = image.resize(
                        (520, max(1, int(image.height * 520 / image.width))), Image.LANCZOS
                    )
                buffer = BytesIO()
                image.save(buffer, format="PNG")
                entry["image"] = "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")
            except Exception:  # 图片损坏不影响解析，AI 只看图注也能判断
                entry["image"] = None
        figures.append(entry)
    return {"figures": figures}


def previous_any_picture(paragraph):
    node = paragraph.getprevious()
    while node is not None:
        if node.tag == W + "p":
            if node.findall(".//" + W + "drawing"):
                return node
            if text(node).strip():
                return None
        node = node.getprevious()
    return None


def mark_chart(paragraph, chart):
    section = chart["kind"]
    if section == "outcome":
        section += ":" + str(chart["code"])
    paragraph.find(".//" + WP + "docPr").set("name", "report:" + section)


def place_figures(parts, roots, payload):
    """按本次数据重绘图表并落在模板的图位，返回落位数量。"""
    plan = chart_plan(payload)
    has_attainment = any(item["kind"] == "summary" for item in plan)
    name = "word/document.xml"
    root = roots.get(name)
    if root is None:
        return 0
    labels = labels_of(plan)
    remaining = list(plan)
    anchors = figure_anchors(root)
    wanted = figure_types(payload)

    def take(predicate):
        for item in remaining:
            if predicate(item):
                remaining.remove(item)
                return item
        return None

    placements = []
    for position, anchor in enumerate(anchors, start=1):
        if anchor["kind"] == "caption":
            plain = anchor["text"]
            is_attainment = "达成度" in plain or "目标达成" in plain
            if not is_attainment and any(word in plain for word in CAPTION_SKIP):
                continue
            chart = None
            code = re.search(r"课程目标\s*([0-9]+(?:\.[0-9]+)?)", plain)
            is_distribution = any(word in plain for word in ("成绩分布", "分数段", "成绩分段"))
            if is_distribution:
                chart = take(lambda item: item["kind"] == "distribution")
                if chart is None:
                    anchor["orphan"] = True
                    continue
            elif code:
                target = code.group(1)
                chart = take(
                    lambda item, t=target: item["kind"] == "outcome"
                    and (item["match"] == t or item["match"].endswith("." + t) or item["match"].endswith(t))
                )
                if chart is None:
                    chart = take(lambda item: item["kind"] == "outcome")
                if chart is None:
                    # 图注指向的课程目标在本课程不存在（模板是别的课的成品报告），
                    # 旧图留着就是别的班的数据，必须连同图注一起摘掉。
                    anchor["orphan"] = True
                    continue
            else:
                if is_attainment and not has_attainment:
                    anchor["orphan"] = True
                    continue
                chart = take(lambda item: item["kind"] == "summary")
                if chart is None:
                    chart = take(lambda item: True)
            if chart is None:
                continue
        else:
            context = norm(nearby_text(anchor["paragraph"]))
            if ("达成度" in context or "目标达成" in context) and not has_attainment:
                paragraph = anchor["paragraph"]
                if paragraph.getparent() is not None:
                    paragraph.getparent().remove(paragraph)
                continue
            chart = None
            if any(word in context for word in ("成绩", "分数段", "分段")):
                chart = take(lambda item: item["kind"] == "distribution")
            if chart is None:
                chart = take(lambda item: item["kind"] == "summary")
            if chart is None:
                chart = take(lambda item: True)
            if chart is None:
                continue
        placements.append((anchor, chart, pick_type(chart, wanted.get(position), anchor["text"])))

    # 目标不存在的图注：旧图是别的班的数据，留在报告里就是错误信息，连带删掉。
    for anchor in anchors:
        if not anchor.get("orphan"):
            continue
        paragraph = anchor["paragraph"]
        previous = previous_picture(paragraph)
        if previous is not None:
            previous.getparent().remove(previous)
        if paragraph.getparent() is not None:
            paragraph.getparent().remove(paragraph)

    work_dir = tempfile.mkdtemp(prefix="qr-figure-")
    placed_count = 0
    last_paragraph = None
    number = max([anchor.get("number") or 0 for anchor in anchors] + [0])
    try:
        for index, (anchor, chart, kind) in enumerate(placements, start=1):
            path = render_chart(chart, kind, labels, work_dir, index)
            width, height = image_size(path)
            with open(path, "rb") as source:
                media = add_media(parts, source.read(), index)
            rid = add_image_relationship(parts, media)
            ensure_png_default(parts)
            paragraph = anchor["paragraph"]
            if anchor["kind"] == "placeholder":
                cx = DEFAULT_FIGURE_WIDTH
                replace_with_picture(paragraph, rid, cx, int(cx * height / width), index)
                picture = paragraph
            else:
                previous = previous_picture(paragraph)
                old = extent_of(previous) if previous is not None else None
                cx = old[0] if old else DEFAULT_FIGURE_WIDTH
                cy = int(cx * height / width)
                if previous is not None:
                    replace_with_picture(previous, rid, cx, cy, index)
                    picture = previous
                else:
                    picture = picture_paragraph(rid, cx, cy, index)
                    paragraph.addprevious(picture)
            mark_chart(picture, chart)
            placed_count += 1
            last_paragraph = paragraph

        # 模板图位比课程目标少时，补出「图N 课程目标X达成情况分布」，沿用同样版式。
        leftovers = [item for item in remaining if item["kind"] == "outcome"]
        caption_like = next(
            (anchor["paragraph"] for anchor in anchors if anchor["kind"] == "caption"), None
        )
        for item in leftovers:
            if last_paragraph is None:
                break
            index = len(placements) + leftovers.index(item) + 1
            kind = pick_type(item, None, "")
            path = render_chart(item, kind, labels, work_dir, index)
            width, height = image_size(path)
            with open(path, "rb") as source:
                media = add_media(parts, source.read(), index)
            rid = add_image_relationship(parts, media)
            ensure_png_default(parts)
            cx = DEFAULT_FIGURE_WIDTH
            picture = picture_paragraph(rid, cx, int(cx * height / width), index, like=caption_like)
            mark_chart(picture, item)
            number += 1
            caption = (
                deepcopy(caption_like)
                if caption_like is not None
                else etree.Element(W + "p")
            )
            set_paragraph_text(caption, f"图{number} 课程目标{item['label']}达成情况分布")
            last_paragraph.addnext(picture)
            picture.addnext(caption)
            last_paragraph = caption
            placed_count += 1
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)
    if placed_count == 0:
        return 0
    return placed_count



def run():
    mode, input_path, output_path = sys.argv[1:4]
    parts, roots = load(input_path)
    slots, targets = discover(roots)
    if mode == "inspect":
        with open(output_path, "w", encoding="utf-8") as output:
            json.dump({"slots": slots}, output, ensure_ascii=False)
        return
    if mode == "figures":
        with open(output_path, "w", encoding="utf-8") as output:
            json.dump(figure_manifest(parts, roots), output, ensure_ascii=False)
        return
    with open(sys.argv[4], encoding="utf-8") as source:
        payload = json.load(source)
    fields, mappings = payload.get("fields", {}), payload.get("mappings", [])
    tables = payload.get("tables", {})
    seen = set()
    for mapping in mappings:
        key, field = mapping["slotId"], mapping["field"]
        if key not in targets or key in seen:
            raise ValueError("模板字段映射无效")
        if (
            field != "BLANK"
            and field not in fields
            and field not in tables
            and field != "outcomeAnalysis"
        ):
            raise ValueError(f"报告缺少字段 {field}")
        seen.add(key)
    if any(slot["kind"] == "TOKEN" and slot["id"] not in seen for slot in slots):
        raise ValueError("模板占位符尚未全部确认")

    def token_offset(item):
        kind, target = targets[item["slotId"]]
        # 同一段落里多个占位符要从后往前替换，否则偏移量会错位。
        return target[1] if kind == "token" else -1

    ordered = sorted(mappings, key=token_offset, reverse=True)
    # 逐目标分析按文档顺序分配：模板里有几段就填几段，多出来的目标追加在最后一段之后。
    outcome_slots = sorted(
        (
            (targets[mapping["slotId"]][1], mapping)
            for mapping in mappings
            if targets[mapping["slotId"]][0] == "outcome" and mapping["field"] != "BLANK"
        ),
        key=lambda item: item[0][2],
    )
    analyses = [
        {"code": str(item.get("code") or ""), "analysis": str(item.get("analysis") or "").strip()}
        for item in (payload.get("outcomeAnalysis") or [])
    ]
    last_outcome = None
    for position, ((paragraph, _code, _index), _mapping) in enumerate(outcome_slots):
        if position >= len(analyses):
            break
        analysis = analyses[position]["analysis"]
        last_outcome = fill_outcome(paragraph, analysis) if analysis else paragraph
    # 模板里段数少于课程目标数时，按同样的版式补出「课程目标N达成情况分析：」小节。
    for item in analyses[len(outcome_slots) :]:
        if not item["analysis"]:
            continue
        if last_outcome is None:
            break
        heading = append_paragraph_after(last_outcome, last_outcome)
        set_paragraph_text(heading, f"课程目标{item['code']}达成情况分析：")
        last_outcome = append_paragraph_after(heading, heading)
        set_paragraph_text(last_outcome, item["analysis"])
    skip = {mapping["slotId"] for _, mapping in outcome_slots}
    improvement = None
    for mapping in ordered:
        if mapping["slotId"] in skip:
            continue
        kind, target = targets[mapping["slotId"]]
        if kind == "token":
            paragraph, start, end = target
            replace_span(paragraph, start, end, "" if mapping["field"] == "BLANK" else value_text(fields, mapping["field"]))
        elif kind == "table":
            table, table_kind = target
            if mapping["field"] == "BLANK" or table_kind == "distribution":
                continue
            fill_attainment(table, tables.get(mapping["field"], {}))
        elif kind == "label":
            if mapping["field"] == "BLANK":
                continue
            value = value_text(fields, mapping["field"])
            if not value:
                continue
            # 标签段落末尾通常是一串空格当填空区：全部收掉，再把取值接上去。
            for node in reversed(list(target.iter(W + "t"))):
                current = node.text or ""
                if not current.strip(" \u3000"):
                    node.text = ""
                    continue
                stripped = current.rstrip(" \u3000")
                node.text = stripped + ("  " if stripped else "")
                node.set(XML_SPACE, "preserve")
                break
            run_node = etree.SubElement(target, W + "r")
            node = etree.SubElement(run_node, W + "t")
            node.text = value
            node.set(XML_SPACE, "preserve")
        elif kind == "section":
            if mapping["field"] == "BLANK":
                continue
            paragraph = fill_section(*target, value_text(fields, mapping["field"]))
        else:
            cell = target
            if mapping["field"] == "BLANK":
                continue
            paragraph = write_cell_text(cell, value_text(fields, mapping["field"]))
        if mapping["field"] == "improvementMeasures" and kind != "table":
            improvement = target if kind == "label" else paragraph

    distribution = tables.get("gradeDistribution")
    if distribution:
        for kind, target in targets.values():
            if kind == "table" and target[1] == "distribution":
                fill_distribution(target[0], distribution)

    # 图表放在最后：先把文字与表格填好，再按本次数据重绘模板里的图位。
    count = place_figures(parts, roots, payload)
    if improvement is not None and improvement.getroottree().getroot() is roots["word/document.xml"]:
        # Some templates put the heading and placeholder in the same paragraph.
        body = value_text(fields, "improvementMeasures")
        content = text(improvement)
        offset = content.find(body) if body else -1
        comparison = payload.get("comparison") or {}
        if (comparison.get("rows") or (comparison and "\n" in body)) and offset > 0 and content[:offset].strip():
            body_paragraph = append_paragraph_after(improvement, improvement)
            replace_span(improvement, offset, len(content), "")
            replace_span(body_paragraph, 0, offset, "")
            improvement = body_paragraph
        # 两轮建议用独立段落，保留模板中标题、图表和正文的先后顺序。
        if comparison and "\n" in body and text(improvement).strip() == body:
            cursor = improvement
            for index, line in enumerate(body.splitlines()):
                if index:
                    cursor = append_paragraph_after(cursor, improvement)
                set_paragraph_text(cursor, line)
        with tempfile.TemporaryDirectory(prefix="qr-compare-") as directory:
            for pair in comparison_charts(payload.get("comparison"), directory):
                picture = etree.Element(W + "p")
                center(picture)
                for path in pair:
                    count += 1
                    with open(path, "rb") as image:
                        media = add_media(parts, image.read(), count)
                    rid = add_image_relationship(parts, media)
                    ensure_png_default(parts)
                    width, height = image_size(path)
                    cx = DEFAULT_FIGURE_WIDTH // 2
                    run = drawing_run(rid, cx, int(cx * height / width), count)
                    mark_chart(run, {"kind": "comparison"})
                    picture.append(run)
                improvement.addprevious(picture)
                caption = etree.Element(W + "p")
                set_paragraph_text(caption, "两期课程目标达成情况对比")
                center(caption)
                picture.addnext(caption)

    for name, root in roots.items():
        line_breaks(root)
        parts[name] = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
    with zipfile.ZipFile(output_path, "w", zipfile.ZIP_DEFLATED) as result:
        for name, data in parts.items():
            result.writestr(name, data)


if __name__ == "__main__":
    run()
