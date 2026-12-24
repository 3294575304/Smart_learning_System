"""教学质量报告图表渲染。

默认模板（docx-generator.py）与自定义模板（custom-template.py）共用同一套绘图
函数：图必须按本次班级数据现场重绘，任何路径都不允许沿用模板里的旧图。

只依赖 Pillow。字体解析放在这里统一处理：Linux 服务器不会自带宋体/Times New
Roman，必须能在常见安装路径里自动找到一份可渲染中文的字体，找不到时退化为
默认字体而不是让整份报告失败。
"""
import math
import os

from PIL import Image, ImageDraw, ImageFont

# 环境变量优先级最高：
# QUALITY_REPORT_CJK_FONT_PATH / QUALITY_REPORT_LATIN_FONT_PATH /
# QUALITY_REPORT_LATIN_BOLD_FONT_PATH。
CJK_FONT_PATHS = [
    r"C:\Windows\Fonts\simsun.ttc",
    r"C:\Windows\Fonts\msyh.ttc",
    "/usr/share/fonts/truetype/msttcorefonts/simsun.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",
    "/usr/share/fonts/truetype/arphic/uming.ttc",
    "/usr/share/fonts/truetype/arphic/ukai.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJKsc-Regular.otf",
    "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
]
LATIN_FONT_PATHS = [
    r"C:\Windows\Fonts\times.ttf",
    "/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
    "/usr/share/fonts/truetype/noto/NotoSerif-Regular.ttf",
]
LATIN_BOLD_FONT_PATHS = [
    r"C:\Windows\Fonts\timesbd.ttf",
    "/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman_Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
    "/usr/share/fonts/truetype/noto/NotoSerif-Bold.ttf",
]
CJK_NAME_HINTS = (
    "simsun", "simhei", "msyh", "wqy-zenhei", "wqy-microhei", "notosanscjk",
    "notoserifcjk", "sourcehansans", "droidsansfallback", "uming", "ukai",
)
LATIN_NAME_HINTS = ("times new roman", "timesbd", "liberationserif", "dejavuserif", "notoserif")
FONT_SCAN_ROOTS = ("/usr/share/fonts", "/usr/local/share/fonts", os.path.expanduser("~/.fonts"))
_resolved_fonts = {}


def _first_existing(paths):
    return next((path for path in paths if path and os.path.exists(path)), None)


def _scan_fonts(hints, limit=4000):
    """在系统字体目录里按文件名关键字兜底查找，避免发行版路径差异导致失败。"""
    visited = 0
    for root_dir in FONT_SCAN_ROOTS:
        if not os.path.isdir(root_dir):
            continue
        for base, _dirs, files in os.walk(root_dir):
            for name in files:
                visited += 1
                if visited > limit:
                    return None
                lowered = name.lower()
                if lowered.endswith((".ttf", ".ttc", ".otf")) and any(
                    hint in lowered for hint in hints
                ):
                    return os.path.join(base, name)
    return None


def font_path():
    """返回一份可渲染中文的字体文件；找不到时返回 None（图表会走默认字体兜底）。"""
    if "cjk" in _resolved_fonts:
        return _resolved_fonts["cjk"]
    path = _first_existing(
        [os.environ.get("QUALITY_REPORT_CJK_FONT_PATH")] + CJK_FONT_PATHS
    ) or _scan_fonts(CJK_NAME_HINTS)
    _resolved_fonts["cjk"] = path
    return path


def latin_font_path(bold=False):
    key = "latin-bold" if bold else "latin"
    if key in _resolved_fonts:
        return _resolved_fonts[key]
    env_name = "QUALITY_REPORT_LATIN_BOLD_FONT_PATH" if bold else "QUALITY_REPORT_LATIN_FONT_PATH"
    explicit = LATIN_BOLD_FONT_PATHS if bold else LATIN_FONT_PATHS
    hints = ("timesbd", "liberationserif-bold", "dejavuserif-bold") if bold else LATIN_NAME_HINTS
    path = _first_existing([os.environ.get(env_name)] + explicit)
    if not path:
        path = _scan_fonts(hints)
    if not path:
        # 粗体缺失时退回正体，宁可用正体也不要让整份报告失败
        path = latin_font_path(False) if bold else None
    _resolved_fonts[key] = path
    return path


def chart_font(size, bold=False, latin=False):
    path = latin_font_path(bold) if latin else font_path()
    if path:
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            pass
    # 兜底：仍有可用字体就绝不因为字体问题中断整份报告，文字可能退化为方块但表格与数据完整。
    return ImageFont.load_default(size)


def chart_canvas(title, width=1400, height=800):
    image = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(image)
    if title:
        draw.text((width / 2, 20), title, anchor="ma", fill="black", font=chart_font(34, True))
    return image, draw, width, height


def _label_of(code, label_fn=None):
    return label_fn(code) if label_fn else str(code)


def dashed_line(draw, left, right, y, color="#E33434"):
    for x in range(int(left), int(right), 21):
        draw.line((x, y, min(x + 13, right), y), fill=color, width=4)


def chart_legend(draw, right, top, entries):
    font = chart_font(27)
    left = right - 80 - max(draw.textlength(label, font=font) for label, _, _ in entries)
    draw.rectangle((left, top, right, top + 40 * len(entries) + 10), fill="white", outline="#B9B9B9")
    for i, (label, color, style) in enumerate(entries):
        y = top + 25 + i * 40
        if style == "dash":
            dashed_line(draw, left + 12, left + 58, y, color)
        elif style == "line":
            draw.line((left + 12, y, left + 58, y), fill=color, width=4)
        else:
            draw.rectangle((left + 12, y - 9, left + 58, y + 9), fill=color)
        draw.text((left + 66, y), label, anchor="lm", font=font, fill="#404040")


def draw_gridline(draw, left, right, y):
    for x in range(left, right, 8):
        draw.line((x, y, min(x + 4, right), y), fill="#B9BEC6", width=1)


def grouped_outcome_chart(items, output, label_fn=None):
    """图1：各课程目标达成度（蓝）与学生问卷自评（橙）对照柱状图。"""
    image, draw, width, height = chart_canvas("课程目标达成情况分析", height=834)
    draw.rectangle((1, 1, width - 2, height - 2), outline="#D9D9D9", width=2)
    left, top, right, bottom = 120, 66, width - 55, height - 135
    draw.line((left, bottom, right, bottom), fill="#A6A6A6", width=2)
    def y_for(value):
        return bottom - value * (bottom - top) / 1.15

    for tick in range(6):
        y = y_for(tick / 5)
        draw.text((left - 15, y), f"{tick / 5:.2f}", anchor="rm", fill="#595959", font=chart_font(32, latin=True))
    has_survey = any(item.get("surveyNormalized") is not None for item in items)
    gap = (right - left) / max(len(items), 1)
    for index, item in enumerate(items):
        bar_width = gap * (0.40 if has_survey else 0.62)
        pair_width = bar_width * (2 if has_survey else 1)
        x = left + index * gap + (gap - pair_width) / 2
        if has_survey and item.get("surveyNormalized") is None:
            x += bar_width / 2
        values = [(item["attainmentIndex"], "#406BB5")]
        if item.get("surveyNormalized") is not None:
            values.append((item["surveyNormalized"], "#ED7D31"))
        for offset, (value, color) in enumerate(values):
            normalized = max(0.0, min(1.0, float(value)))
            x0 = x + offset * bar_width
            y = y_for(normalized)
            draw.rectangle((x0, y, x0 + bar_width - 3, bottom), fill=color)
            draw.text((x0 + bar_width / 2, y - 10), f"{normalized:.2f}", anchor="ms", fill="#595959", font=chart_font(34, latin=True))
        draw.text(
            (left + (index + 0.5) * gap, bottom + 24),
            f"目标{_label_of(item['code'], label_fn)}",
            anchor="ma",
            fill="#595959",
            font=chart_font(32),
        )
    for tick in range(1, 6):
        draw_gridline(draw, left, right, y_for(tick / 5))
    entries = [("达成度计算值", "#406BB5", "bar")]
    if has_survey:
        entries.append(("学生问卷调查值", "#ED7D31", "bar"))
    thresholds = [item.get("threshold") for item in items]
    known = {value for value in thresholds if value is not None}
    if known:
        common = len(known) == 1 and None not in thresholds
        for index, value in enumerate(thresholds):
            if value is None:
                continue
            y = y_for(value)
            if common:
                dashed_line(draw, left, right, y)
                break
            dashed_line(draw, left + index * gap, left + (index + 1) * gap, y)
            draw.text((left + (index + 0.5) * gap, y + 8), f"{value:.2f}", anchor="mt",
                      font=chart_font(24, latin=True), fill="#B42323", stroke_width=2, stroke_fill="white")
        label = f"达成度阈值（{next(iter(known)):.2f}）" if common else "各目标达成度阈值"
        entries.append((label, "#E33434", "dash"))
    chart_legend(draw, right - 8, top + 8, entries)
    draw.text((width / 2, height - 42), "课程目标", anchor="mm", font=chart_font(32), fill="#595959")
    draw.rectangle((left, top, right, bottom), outline="#595959", width=2)
    draw.text((35, (top + bottom) / 2), "达\n成\n度", anchor="mm",
              font=chart_font(28), fill="#595959", align="center")
    image.save(output)


def distribution_chart(items, output, statistics=None):
    """总评成绩分段人数柱状图（分段来自本次成绩，非模板示例）。"""
    image, draw, width, height = chart_canvas("总评成绩分布图", height=780)
    left, top, right, bottom = 120, 95, width - 55, height - 155
    maximum = max([int(item.get("count") or 0) for item in items] + [1])
    step = max(1, math.ceil(maximum / 6))
    ceiling = (maximum // step + 1) * step
    for tick in range(0, ceiling + 1, step):
        y = bottom - (bottom - top) * tick / ceiling
        draw.text((left - 12, y), str(tick), anchor="rm", font=chart_font(28, latin=True), fill="#595959")
    gap = (right - left) / max(len(items), 1)
    for index, item in enumerate(items):
        count = int(item.get("count") or 0)
        bar = gap * 0.76
        x0 = left + index * gap + (gap - bar) / 2
        y = bottom - (bottom - top) * count / ceiling
        draw.rectangle((x0, y, x0 + bar, bottom), fill="#406BB5")
        draw.text((x0 + bar / 2, y - 12), str(count), anchor="ms", fill="#595959", font=chart_font(32, latin=True))
        draw.text((x0 + bar / 2, bottom + 22), str(item.get("label") or ""), anchor="ma", fill="#595959", font=chart_font(28))
    for tick in range(step, ceiling, step):
        draw_gridline(draw, left, right, bottom - (bottom - top) * tick / ceiling)
    draw.text((width / 2, height - 75), "分数段", anchor="mm", font=chart_font(30), fill="#595959")
    draw.rectangle((left, top, right, bottom), outline="#595959", width=2)
    draw.text((32, (top + bottom) / 2), "人\n数", anchor="mm",
              font=chart_font(28), fill="#595959", align="center")
    if statistics and statistics.get("participantCount"):
        total = statistics["participantCount"]
        passed = sum(item["count"] for item in items[:-1])
        mean = statistics.get("mean")
        mean_text = f"    平均分：{mean:.1f}" if mean is not None else ""
        draw.text((width / 2, height - 28), f"总人数：{total}{mean_text}    及格率：{passed / total:.1%}",
                  anchor="mm", font=chart_font(28), fill="#595959")
    image.save(output)


def normalize_score(value):
    number = float(value)
    return number / 100 if abs(number) > 1.5 else number


def comparison_charts(comparison, directory):
    """Pair the same objectives in the same order, on identical axes."""
    rows = (comparison or {}).get("rows", [])
    for start in range(0, len(rows), 4):
        group = rows[start:start + 4]
        pair = []
        for key, period, accent in [("previous", "上一轮", "#BD514C"), ("current", "本轮", "#E57C2C")]:
            term = comparison.get(key + "Term") or ""
            title = period if not term or term == period else f"{period} · {term}"
            image, draw, width, _ = chart_canvas(title, width=1080, height=740)
            left, right, bottom = 100, width - 30, 570
            for tick in range(6):
                y = bottom - tick * 90
                draw.line((left, y, right, y), fill="#D8DEE7", width=2)
                draw.text((left - 10, y), f"{tick / 5:.2f}", anchor="rm", font=chart_font(30, latin=True), fill="#475569")
            step = (right - left) / len(group)
            bar = min(144, step * 0.38)
            for index, item in enumerate(group):
                center = left + (index + 0.5) * step
                bars = [(item[key], "#4472C4")]
                survey = item.get(key + "Survey")
                if survey is not None:
                    bars.append((survey, accent))
                for i, (value, color) in enumerate(bars):
                    x = center + (i - (len(bars) - 1) / 2) * (bar + 10)
                    y = bottom - value * 450
                    if value > 0:
                        draw.rectangle((x - bar / 2, y, x + bar / 2, bottom), fill=color)
                    draw.text((x, y - 9), f"{value:.3f}".rstrip("0").rstrip("."), anchor="ms", font=chart_font(32, latin=True), fill="#243449")
                draw.text((center, bottom + 22), "目标" + item["label"], anchor="ma", font=chart_font(32), fill="#334155")
            legend = [("达成度计算值", "#4472C4")]
            if any(row.get(key + "Survey") is not None for row in group):
                legend.append(("学生问卷调查值", accent))
            for i, (name, color) in enumerate(legend):
                x = width / 2 + (i - (len(legend) - 1) / 2) * 380 - 132
                draw.rectangle((x, 671, x + 34, 705), fill=color)
                draw.text((x + 48, 688), name, anchor="lm", font=chart_font(32), fill="#334155")
            path = os.path.join(directory, f"comparison-{start}-{key}.png")
            image.save(path)
            pair.append(path)
        yield pair


def scatter_chart(code, scores, threshold, output, label_fn=None):
    """图N：单个课程目标的学生个体达成度分布。"""
    # Student scores are percentages, including the 0–1.5 point range.
    values = [float(value) / 100 for value in scores]
    expected = normalize_score(threshold)
    image, draw, width, height = chart_canvas(
        f"课程目标{_label_of(code, label_fn)}达成情况分析", height=860
    )
    left, top, right, bottom = 120, 155, width - 65, height - 158
    # The points, grid and threshold share one scale; 0.80 must sit on 0.80.
    def y_for(value):
        return bottom - max(0.0, min(1.0, value)) * (bottom - top)

    for tick in range(6):
        y = y_for(tick / 5)
        draw.line((left, y, right, y), fill="#A6A6A6", width=2)
        draw.text((left - 15, y), f"{tick / 5:.2f}", anchor="rm", fill="black", font=chart_font(30, latin=True))
    draw.rectangle((left, top, right, bottom), outline="#595959", width=2)
    step = max(1, math.ceil((len(values) - 1) / 5))
    tick_indices = sorted(set([1, len(values), *range(1, len(values) + 1, step)]))
    def x_for(index):
        return left + (right - left) * index / max(len(values) - 1, 1)

    for number in tick_indices:
        x = x_for(number - 1)
        draw.line((x, bottom, x, bottom - 10), fill="#A6A6A6", width=2)
        draw.text((x, bottom + 20), str(number), anchor="ma", fill="black", font=chart_font(30, latin=True))
    average = sum(values) / max(len(values), 1)
    draw.line((left, y_for(average), right, y_for(average)), fill="#527ABD", width=4)
    dashed_line(draw, left, right, y_for(expected))
    radius = 8 if len(values) <= 100 else 5
    for index, value in enumerate(values):
        x, y = x_for(index), y_for(value)
        draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill="#7898CB", outline="#527ABD")
    chart_legend(draw, right - 8, 57, [
        (f"平均达成度（{average:.2f}）", "#527ABD", "line"),
        (f"达成度阈值（{expected:.2f}）", "#E33434", "dash"),
    ])
    passed = sum(value >= expected for value in values)
    draw.text((width / 2, height - 75), "学生序号", anchor="mm", font=chart_font(30), fill="#595959")
    draw.text((width / 2, height - 26),
              f"学生数：{len(values)}    达到阈值：{passed}人（{passed / max(len(values), 1):.1%}）    未达到：{len(values) - passed}人",
              anchor="mm", font=chart_font(27), fill="#595959")
    image.save(output)


def image_size(path):
    with Image.open(path) as image:
        return image.size


# ------------------------------------------------------------------ 通用图表
# 模板决定图表形式：同一份数据，饼图/环形图/条形图/横向条形/折线/雷达/散点/
# 柱状都要能画。这里按 spec 渲染，spec 由模板图位（图注 + 原图类型）决定。

PALETTE = ["#5B9BD5", "#ED7D31", "#A5A5A5", "#FFC000", "#70AD47", "#264478", "#9E480E", "#636363"]

CHART_TYPES = (
    "bar", "grouped_bar", "hbar", "pie", "donut", "line", "scatter", "radar",
)


def _color(index):
    return PALETTE[index % len(PALETTE)]


def _text(draw, xy, value, size=30, fill="#404040", anchor="mm", bold=False, latin=False):
    draw.text(xy, str(value), anchor=anchor, fill=fill, font=chart_font(size, bold, latin))


def _value_label(value, percent=False):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return str(value)
    return f"{number:.2f}" if percent else f"{number:g}"


def _frame(spec, width=1400, height=820):
    image, draw, w, h = chart_canvas(spec.get("title") or "", width, height)
    draw.rectangle((1, 1, w - 2, h - 2), outline="#D9D9D9", width=2)
    return image, draw, w, h


def _nice_top(value, ticks=5):
    """把轴上限收成 5/10/20/25 这类整数刻度，避免出现 5.52、11.04。"""
    if value <= 0:
        return 1.0
    raw = value / ticks
    base = 10 ** math.floor(math.log10(raw))
    for multiple in (1, 2, 2.5, 5, 10):
        step = multiple * base
        if step >= raw:
            return step * ticks
    return raw * ticks


def _axis_scale(values, percent):
    numbers = [float(value or 0) for value in values if value is not None]
    if percent:
        return 0.0, 1.0, lambda tick: f"{tick:.2f}"
    top = max(numbers) if numbers else 1.0
    top = _nice_top(top) if top > 0 else 1.0
    if float(top).is_integer():
        return 0.0, top, lambda tick: f"{tick:g}"
    return 0.0, top, lambda tick: f"{tick:.1f}"


def _bars(spec, output, horizontal=False):
    series = spec.get("series") or []
    categories = [str(item) for item in spec.get("categories") or []]
    if not series or not categories:
        raise ValueError("柱状图缺少数据")
    values = [float(value or 0) for value in series[0]["values"]]
    percent = bool(spec.get("percent"))
    low, high, fmt = _axis_scale(values, percent)
    width, height = (1400, max(700, 150 + 60 * len(categories))) if horizontal else (1400, 820)
    image, draw, w, h = _frame(spec, width, height)
    if horizontal:
        left, top, right, bottom = 300, 100, w - 130, h - 80
    else:
        left, top, right, bottom = 130, 90, w - 60, h - 150
    for tick in range(6):
        ratio = tick / 5
        value = low + (high - low) * ratio
        if horizontal:
            x = left + (right - left) * ratio
            draw.line((x, top, x, bottom), fill="#E7E6E6", width=2)
            _text(draw, (x, bottom + 26), fmt(value), 26, "#595959", "ma", latin=True)
        else:
            y = bottom - (bottom - top) * ratio
            draw.line((left, y, right, y), fill="#E7E6E6", width=2)
            _text(draw, (left - 16, y), fmt(value), 26, "#595959", "rm", latin=True)
    if horizontal:
        slot = (bottom - top) / max(len(categories), 1)
        bar = slot * 0.52
        for index, (name, value) in enumerate(zip(categories, values)):
            y0 = top + index * slot + (slot - bar) / 2
            length = (right - left) * max(0.0, min(1.0, (value - low) / (high - low or 1)))
            draw.rectangle((left, y0, left + max(length, 2), y0 + bar), fill=_color(index))
            _text(draw, (left - 16, y0 + bar / 2), name, 26, "#404040", "rm")
            _text(draw, (left + length + 12, y0 + bar / 2), _value_label(value, percent), 26, "#595959", "lm", latin=True)
        draw.line((left, bottom, right, bottom), fill="#A6A6A6", width=2)
    else:
        slot = (right - left) / max(len(categories), 1)
        bar = slot * 0.42
        for index, (name, value) in enumerate(zip(categories, values)):
            x0 = left + index * slot + (slot - bar) / 2
            y = bottom - (bottom - top) * max(0.0, min(1.0, (value - low) / (high - low or 1)))
            draw.rectangle((x0, y, x0 + bar, bottom), fill=_color(index))
            _text(draw, (x0 + bar / 2, y - 12), _value_label(value, percent), 26, "#595959", "ms", latin=True)
            _text(draw, (x0 + bar / 2, bottom + 24), name, 26, "#404040", "ma")
        draw.line((left, bottom, right, bottom), fill="#A6A6A6", width=2)
    image.save(output)


def _grouped(spec, output):
    series = [item for item in (spec.get("series") or []) if item.get("values")]
    categories = [str(item) for item in spec.get("categories") or []]
    if not series or not categories:
        raise ValueError("对照柱状图缺少数据")
    percent = bool(spec.get("percent"))
    flat = [value for item in series for value in item["values"]]
    low, high, fmt = _axis_scale(flat, percent)
    image, draw, w, h = _frame(spec, 1400, 820)
    left, top, right, bottom = 130, 90, w - 60, h - 140
    for tick in range(6):
        y = bottom - (bottom - top) * tick / 5
        draw.line((left, y, right, y), fill="#E7E6E6", width=2)
        _text(draw, (left - 16, y), fmt(low + (high - low) * tick / 5), 26, "#595959", "rm", latin=True)
    slot = (right - left) / max(len(categories), 1)
    bar = slot * (0.62 / max(len(series), 1))
    for index, category in enumerate(categories):
        base = left + index * slot + (slot - bar * len(series)) / 2
        for order, item in enumerate(series):
            raw = item["values"][index] if index < len(item["values"]) else 0
            value = float(raw or 0)
            y = bottom - (bottom - top) * max(0.0, min(1.0, (value - low) / (high - low or 1)))
            x0 = base + order * bar
            draw.rectangle((x0, y, x0 + bar - 4, bottom), fill=_color(order))
            _text(draw, (x0 + (bar - 4) / 2, y - 10), _value_label(value, percent), 24, "#595959", "ms", latin=True)
        _text(draw, (left + (index + 0.5) * slot, bottom + 24), category, 26, "#404040", "ma")
    draw.line((left, bottom, right, bottom), fill="#A6A6A6", width=2)
    legend_x = w / 2 - (170 * len(series))
    for order, item in enumerate(series):
        x = legend_x + order * 340
        draw.rectangle((x, h - 46, x + 26, h - 22), fill=_color(order))
        _text(draw, (x + 38, h - 34), item.get("name") or "", 26, "#595959", "lm")
    image.save(output)


def _pie(spec, output, donut=False):
    series = (spec.get("series") or [{}])[0]
    values = [max(0.0, float(value or 0)) for value in series.get("values") or []]
    categories = [str(item) for item in spec.get("categories") or []]
    if not values or not categories:
        raise ValueError("饼图缺少数据")
    total = sum(values) or 1.0
    image, draw, w, h = _frame(spec, 1240, 820)
    box = (110, 90, 720, 700)
    start = -90.0
    for index, value in enumerate(values):
        sweep = 360.0 * value / total
        draw.pieslice(box, start, start + sweep, fill=_color(index), outline="white", width=3)
        if sweep >= 22:
            angle = math.radians(start + sweep / 2)
            cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
            radius = (box[2] - box[0]) / 2 * 0.62
            _text(
                draw,
                (cx + math.cos(angle) * radius, cy + math.sin(angle) * radius),
                f"{value / total * 100:.1f}%",
                26,
                "white",
                "mm",
                True,
                True,
            )
        start += sweep
    if donut:
        draw.ellipse((300, 280, 530, 510), fill="white")
    legend_x = 760
    legend_y = 130
    for index, (name, value) in enumerate(zip(categories, values)):
        y = legend_y + index * 52
        draw.rectangle((legend_x, y - 13, legend_x + 26, y + 13), fill=_color(index))
        _text(draw, (legend_x + 38, y), f"{name} {value:g}", 26, "#404040", "lm")
    image.save(output)


def _threshold_label(draw, x, y, value, anchor="la"):
    text_value = f"期望值 {float(value):.2f}"
    font = chart_font(26)
    box = draw.textbbox((x, y), text_value, font=font, anchor=anchor)
    draw.rectangle((box[0] - 5, box[1] - 3, box[2] + 5, box[3] + 3), fill="white")
    draw.text((x, y), text_value, anchor=anchor, fill="#806000", font=font)


def _line(spec, output):
    series = [item for item in (spec.get("series") or []) if item.get("values")]
    categories = [str(item) for item in spec.get("categories") or []]
    if not series:
        raise ValueError("折线图缺少数据")
    percent = bool(spec.get("percent"))
    flat = [value for item in series for value in item["values"]]
    low, high, fmt = _axis_scale(flat, percent)
    image, draw, w, h = _frame(spec, 1400, 820)
    left, top, right, bottom = 130, 90, w - 60, h - 140
    for tick in range(6):
        y = bottom - (bottom - top) * tick / 5
        draw.line((left, y, right, y), fill="#E7E6E6", width=2)
        _text(draw, (left - 16, y), fmt(low + (high - low) * tick / 5), 26, "#595959", "rm", latin=True)

    def x_for(index, count):
        return left + (right - left) * index / max(count - 1, 1)

    for order, item in enumerate(series):
        values = [float(value or 0) for value in item["values"]]
        points = []
        for index, value in enumerate(values):
            y = bottom - (bottom - top) * max(0.0, min(1.0, (value - low) / (high - low or 1)))
            points.append((x_for(index, len(values)), y))
        if len(points) > 1:
            draw.line(points, fill=_color(order), width=4)
        for x, y in points:
            draw.ellipse((x - 5, y - 5, x + 5, y + 5), fill=_color(order))
    if spec.get("threshold") is not None:
        value = float(spec["threshold"])
        y = bottom - (bottom - top) * max(0.0, min(1.0, (value - low) / (high - low or 1)))
        draw.line((left, y, right, y), fill="#FFC000", width=4)
        _threshold_label(draw, left + 10, y - 26, value)
    if categories:
        step = max(1, math.ceil(len(categories) / 8))
        for index in range(0, len(categories), step):
            _text(draw, (x_for(index, len(categories)), bottom + 24), categories[index], 24, "#595959", "ma")
    draw.line((left, bottom, right, bottom), fill="#A6A6A6", width=2)
    legend_x = w / 2 - (170 * len(series))
    for order, item in enumerate(series):
        x = legend_x + order * 340
        draw.rectangle((x, h - 46, x + 26, h - 22), fill=_color(order))
        _text(draw, (x + 38, h - 34), item.get("name") or "", 26, "#595959", "lm")
    image.save(output)


def _radar(spec, output):
    series = [item for item in (spec.get("series") or []) if item.get("values")]
    categories = [str(item) for item in spec.get("categories") or []]
    if not series or len(categories) < 3:
        raise ValueError("雷达图至少需要三个维度")
    percent = bool(spec.get("percent"))
    flat = [float(value or 0) for item in series for value in item["values"]]
    low, high, _fmt = _axis_scale(flat, percent)
    image, draw, w, h = _frame(spec, 1100, 860)
    cx, cy, radius = 550, 430, 250
    count = len(categories)

    def point(index, ratio):
        angle = -math.pi / 2 + 2 * math.pi * index / count
        return cx + math.cos(angle) * radius * ratio, cy + math.sin(angle) * radius * ratio

    for ring in range(1, 6):
        polygon = [point(index, ring / 5) for index in range(count)]
        draw.line(polygon + [polygon[0]], fill="#D9D9D9", width=2)
    for index in range(count):
        draw.line((cx, cy, *point(index, 1)), fill="#D9D9D9", width=2)
        x, y = point(index, 1.16)
        _text(draw, (x, y), categories[index], 26, "#404040", "mm")
    for order, item in enumerate(series):
        polygon = []
        for index, raw in enumerate(item["values"]):
            value = float(raw or 0)
            ratio = max(0.0, min(1.0, (value - low) / (high - low or 1)))
            polygon.append(point(index, ratio))
        if len(polygon) == count:
            draw.polygon(polygon, fill=None, outline=_color(order), width=4)
            for x, y in polygon:
                draw.ellipse((x - 6, y - 6, x + 6, y + 6), fill=_color(order))
    legend_x = w / 2 - (170 * len(series))
    for order, item in enumerate(series):
        x = legend_x + order * 340
        draw.rectangle((x, h - 46, x + 26, h - 22), fill=_color(order))
        _text(draw, (x + 38, h - 34), item.get("name") or "", 26, "#595959", "lm")
    image.save(output)


def render_spec(spec, output):
    """按模板图位要求的图表类型渲染；类型不认识时退回纵向柱状图。"""
    kind = (spec.get("type") or "bar").lower()
    if kind not in CHART_TYPES:
        kind = "bar"
    if kind == "scatter":
        scatter_chart(
            spec.get("code") or "",
            spec.get("scores") or [],
            spec.get("threshold") if spec.get("threshold") is not None else 0.6,
            output,
            label_fn=spec.get("label_fn"),
        )
        return kind
    if kind == "grouped_bar":
        _grouped(spec, output)
    elif kind == "pie":
        _pie(spec, output, donut=False)
    elif kind == "donut":
        _pie(spec, output, donut=True)
    elif kind == "line":
        _line(spec, output)
    elif kind == "radar":
        _radar(spec, output)
    elif kind == "hbar":
        _bars(spec, output, horizontal=True)
    else:
        _bars(spec, output)
    return kind

