import importlib.util
import json
import os
import sys
import tempfile
import zipfile
from pathlib import Path
from docx import Document

sys.dont_write_bytecode = True

spec = importlib.util.spec_from_file_location("custom", "services/quality-reports/custom-template.py")
custom = importlib.util.module_from_spec(spec)
spec.loader.exec_module(custom)
root = Path(".data/tmp").resolve()
root.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(dir=root) as temp:
    template, output = Path(temp) / "template.docx", Path(temp) / "output.docx"
    doc = Document()
    paragraph = doc.add_paragraph()
    paragraph.add_run("课程：{{课程").bold = True
    paragraph.add_run("名称}} / {{平均分}}")
    doc.sections[0].header.paragraphs[0].text = "{{学期}}"
    table = doc.add_table(rows=2, cols=2)
    table.cell(0, 0).text = "成绩分析"
    table.cell(1, 0).text = "签名"
    doc.save(template)
    parts, roots = custom.load(template)
    slots, targets = custom.discover(roots)
    assert len(slots) == 5, slots
    fields = {"courseName": "示例课程", "mean": "78.50", "term": "2026-2", "gradeAnalysis": "第一行\n第二行"}
    mappings = []
    for slot in slots:
        field = {"课程名称": "courseName", "平均分": "mean", "学期": "term"}.get(slot["label"], "gradeAnalysis" if slot["label"].startswith("成绩分析") else "BLANK")
        mappings.append({"slotId": slot["id"], "field": field})
    payload = Path(temp) / "payload.json"
    payload.write_text(json.dumps({"fields": fields, "mappings": mappings}), encoding="utf-8")
    import sys
    sys.argv = ["custom", "render", str(template), str(output), str(payload)]
    custom.run()
    actual = Document(output)
    assert actual.paragraphs[0].text == "课程：示例课程 / 78.50"
    assert actual.paragraphs[0].runs[0].bold is True
    assert actual.sections[0].header.paragraphs[0].text == "2026-2"
    assert actual.tables[0].cell(0, 1).text == "第一行\n第二行"
    assert actual.tables[0].cell(1, 1).text == ""
    with zipfile.ZipFile(output) as result:
        assert result.read("word/styles.xml") == parts["word/styles.xml"]
    # Security cases must reject the entire upload.
    bad = Path(temp) / "bad.docx"
    for name, data in [("../evil", b"x"), ("word/vbaProject.bin", b"x"), ("word/embeddings/object.bin", b"x"), ("word/_rels/evil.rels", b'<Relationships><Relationship TargetMode="External"/></Relationships>'), ("word/evil.xml", b'<!DOCTYPE x [<!ENTITY x "bad">]><x/>'), ("word/big.bin", b"x" * (11 * 1024 * 1024))]:
        with zipfile.ZipFile(bad, "w", zipfile.ZIP_DEFLATED) as result:
            for key, value in parts.items():
                result.writestr(key, value)
            result.writestr(name, data)
        try:
            custom.load(bad)
            raise AssertionError("Accepted unsafe template: " + name)
        except ValueError:
            pass
no_attainment = Document()
no_attainment.add_paragraph("图1 课程目标达成度与自评对比")
no_attainment.add_paragraph("其他内容")
assert custom.place_figures({}, {"word/document.xml": no_attainment._element}, {}) == 0
assert [paragraph.text for paragraph in no_attainment.paragraphs] == ["其他内容"]
print("custom template checks passed")

# 图表必须按本次数据重绘：模板里的旧图（上一届的成品报告）不能留在报告里。
with tempfile.TemporaryDirectory(dir=root) as temp:
    temp = Path(temp)
    from PIL import Image
    from docx.shared import Inches

    stale = temp / "stale.png"
    Image.new("RGB", (400, 240), "red").save(stale)
    template, output = temp / "figures.docx", temp / "figures-out.docx"
    doc = Document()
    doc.add_paragraph("（可附图）")
    picture = doc.add_paragraph()
    picture.add_run().add_picture(str(stale), width=Inches(4))
    doc.add_paragraph("图1 课程目标达成情况分析图")
    doc.save(template)

    payload = temp / "figures.json"
    payload.write_text(
        json.dumps(
            {
                "fields": {},
                "mappings": [],
                "charts": {
                    # 模拟模型识图结果：占位处是饼图、图1 是雷达图（只有两个维度，
                    # 应自动退回对照柱状）、逐目标图是折线。
                    "figures": [
                        {"index": 1, "type": "pie"},
                        {"index": 2, "type": "radar"},
                        {"index": 3, "type": "line"},
                    ],
                    "distribution": [
                        {"label": "90-100", "count": 3, "ratio": "30.00%"},
                        {"label": "<60", "count": 7, "ratio": "70.00%"},
                    ],
                    "outcomes": [
                        {
                            "code": "OBJ-1.1",
                            "label": "1.1",
                            "match": "1.1",
                            "attainment": 0.75,
                            "survey": 0.9,
                            "scores": [0.6, 0.75, 0.9, 1.0],
                            "threshold": 0.68,
                        },
                        {
                            "code": "OBJ-2.1",
                            "label": "2.1",
                            "match": "2.1",
                            "attainment": 0.8,
                            "survey": None,
                            "scores": [0.7, 0.8, 0.85, 0.95],
                            "threshold": 0.68,
                        },
                    ],
                },
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    sys.argv = ["custom", "render", str(template), str(output), str(payload)]
    custom.run()

    actual = Document(output)
    # （可附图）→ 成绩分布图；图1 → 达成度对照图；模板图位不够，补出图2、图3。
    assert len(actual.inline_shapes) == 4, len(actual.inline_shapes)
    captions = [p.text for p in actual.paragraphs if p.text.strip()]
    assert "图2 课程目标1.1达成情况分布" in captions, captions
    assert "图3 课程目标2.1达成情况分布" in captions, captions
    with zipfile.ZipFile(output) as result:
        media = [name for name in result.namelist() if "qr-figure" in name]
        assert len(media) == 4, media
        document = result.read("word/document.xml")
        for section in (b"distribution", b"summary", b"outcome:OBJ-1.1", b"outcome:OBJ-2.1"):
            assert b"report:" + section in document
        assert b"qr-figure" not in document  # 图片走关系引用，不内联进 XML
        # 旧图仍留在包里但已不被任何 blip 引用，正文不会显示上一届的图。
        rels = result.read("word/_rels/document.xml.rels").decode()
        assert rels.count("qr-figure") == 4, rels

print("custom template figure checks passed")

# A changed dash, extra bucket, and a blanked mapping cannot retain old counts.
with tempfile.TemporaryDirectory(dir=root) as temp:
    template, output = Path(temp) / "template.docx", Path(temp) / "output.docx"
    doc = Document()
    table = doc.add_table(rows=3, cols=7)
    for row, values in zip(table.rows, [
        ["成绩分段", "90–100", "80－89", "70-79", "60-69", "＜60", "旧分段"],
        ["人数", "10", "11", "12", "13", "14", "15"],
        ["比例", "10%", "11%", "12%", "13%", "14%", "15%"],
    ]):
        for cell, value in zip(row.cells, values):
            cell.text = value
    doc.add_paragraph("图1 总评成绩分布图")
    doc.save(template)
    labels = ["90-100", "80-89", "70-79", "60-69", "<60"]
    counts = [9, 28, 28, 28, 3]
    ratios = ["9.38%", "29.17%", "29.17%", "29.17%", "3.13%"]
    _, roots = custom.load(template)
    slots, _ = custom.discover(roots)
    payload = Path(temp) / "payload.json"
    payload.write_text(json.dumps({
        "mappings": [{"slotId": slots[0]["id"], "field": "BLANK"}],
        "tables": {"gradeDistribution": {"labels": labels, "counts": counts, "ratios": ratios}},
        "charts": {
            "distribution": [{"label": label, "count": count} for label, count in zip(labels, counts)],
            "outcomes": [{"code": "1", "attainment": 0.8}],
        },
    }), encoding="utf-8")
    call = sys.argv
    try:
        sys.argv = ["custom-template.py", "render", str(template), str(output), str(payload)]
        custom.run()
    finally:
        sys.argv = call
    report = Document(output)
    assert [[c.text for c in row.cells] for row in report.tables[0].rows] == [
        ["分段", *labels], ["人数", *map(str, counts)], ["比例", *ratios],
    ]
    assert len(report.inline_shapes) == 1

# The comparison belongs to the improvement section even without other chart slots.
with tempfile.TemporaryDirectory(dir=root) as temp:
    template = Path(temp) / "template.docx"
    output = Path(temp) / "out.docx"
    payload = Path(temp) / "payload.json"
    doc = Document()
    doc.add_paragraph("2.持续改进措施：{{持续改进措施}}")
    doc.save(template)
    _, roots = custom.load(template)
    slots, _ = custom.discover(roots)
    measures = ["（1）上一轮教学问题与改进计划", "分步训练", "（2）本轮改进措施与成效", "课堂练习反馈"]
    for rows in ([], [{"label":"1.1", "previous":0, "current":0.75, "currentSurvey":0.87}]):
        payload.write_text(json.dumps({
            "fields":{"improvementMeasures":"\n".join(measures)},
            "mappings":[{"slotId":slots[0]["id"],"field":"improvementMeasures"}],
            "comparison":{"previousTerm":"2025", "currentTerm":"2026", "rows":rows},
        }),encoding="utf-8")
        sys.argv = ["custom", "render", str(template), str(output), str(payload)]
        custom.run()
        assert [p.text for p in Document(output).paragraphs[-len(measures):]] == measures
        with zipfile.ZipFile(output) as result:
            xml = result.read("word/document.xml").decode()
            assert xml.count("report:comparison") == 2 * int(bool(rows))
            if rows:
                assert xml.index("2.持续改进措施：") < xml.index("report:comparison") < xml.index("两期课程目标达成情况对比") < xml.index("分步训练")
