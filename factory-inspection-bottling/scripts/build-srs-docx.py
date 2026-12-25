"""Build docs/SRS-FactoryCheck.docx and .pdf from docs/SRS-FactoryCheck.md in the faculty
thesis-manual format (คู่มือปริญญานิพนธ์ 2568, บทที่ 3):

  * TH Sarabun New: body and headings 16 pt, document title 18 pt bold, table text 12 pt (3.6.1)
  * Thai distributed justification, A4, margins top/left 1.5", right/bottom 1"
  * page number top right, 1" from the top edge, none on the first page (3.4)
  * headings numbered, each level 0.5" further in, body text one step further (3.5.2, 3.5.4)
  * every table has "ตารางที่ x.y" above it (3.6.2); a table that runs onto the next page
    repeats its caption as "ตารางที่ x.y ... (ต่อ)" with the header row (3.6.5)
  * every figure has "รูปที่ x.y" centred below it (3.7.2)
  * no bullets, no half-empty pages: a figure that does not fit is moved after the text that
    follows it, the way a float works, instead of leaving the rest of the page blank

The markdown mirrors the Claude Docs source. Each use case there is one table plus labelled
sub-tables; this script lays it out the way the thesis appendix does: a numbered caption on
every table and sub-headings 4.x.1 to 4.x.5 for conditions and event flows.

Usage: python3 scripts/build-srs-docx.py   (needs pandoc, python-docx, soffice, poppler)
"""
import copy
import io
import re
import shutil
import struct
import subprocess
import tempfile
import zipfile
from pathlib import Path

from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
SRC = DOCS / "SRS-FactoryCheck.md"
OUT = DOCS / "SRS-FactoryCheck.docx"
PDF = OUT.with_suffix(".pdf")
FONT = "TH Sarabun New"
PAGE_W, PAGE_H = 8.27, 11.69
TEXT_WIDTH = Inches(PAGE_W - 1.5 - 1.0)
TEXT_HEIGHT = Inches(PAGE_H - 1.5 - 1.0)
TABLE_PT = 12
BODY_PT = 16
LINE = Pt(20)  # one blank line of 16 pt TH Sarabun New
THAI_MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม",
               "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"]
EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
CAPTION_TABLE = re.compile(r"ตารางที่ \d+\.\d+")
CAPTION_FIGURE = re.compile(r"รูปที่ \d+\.\d+")


# ------------------------------------------------------------------ markdown
def md_table(rows):
    head, *body = rows
    out = ["| " + " | ".join(head) + " |", "| " + " | ".join("---" for _ in head) + " |"]
    out += ["| " + " | ".join(r) + " |" for r in body]
    return "\n".join(out)


def parse_table(lines):
    rows = []
    for line in lines:
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if all(re.fullmatch(r":?-{3,}:?", c) for c in cells):
            continue
        rows.append(cells)
    return rows


def split_blocks(text):
    """Markdown body -> list of ("table", rows) / ("text", line) blocks, blank lines dropped."""
    blocks, buf = [], []
    for line in text.split("\n") + [""]:
        if line.startswith("|"):
            buf.append(line)
            continue
        if buf:
            blocks.append(("table", parse_table(buf)))
            buf = []
        if line.strip():
            blocks.append(("text", line))
    return blocks


SUB_LABELS = {
    "ลำดับเหตุการณ์หลัก": ("ลำดับเหตุการณ์หลัก", "ลำดับเหตุการณ์หลักของ {uc}"),
    "ลำดับเหตุการณ์ทางเลือก": ("ลำดับเหตุการณ์ทางเลือก", "ลำดับเหตุการณ์ทางเลือกของ {uc}"),
    "ลำดับเหตุการณ์ข้อยกเว้น": ("ลำดับเหตุการณ์ข้อยกเว้น", "ลำดับเหตุการณ์ข้อยกเว้นของ {uc}"),
    "ตารางสิ่งเร้าและการตอบสนอง": ("สิ่งเร้าและการตอบสนอง", "สิ่งเร้าและการตอบสนองของ {uc}"),
    "ความต้องการที่รองรับ": (None, "ความต้องการที่ {uc} รองรับ"),
}
DETAIL_ROWS = ("เป้าหมาย", "ผู้กระทำหลัก", "ผู้กระทำร่วม", "เหตุเริ่มต้น")


def use_case_section(text):
    """Section 4: one numbered caption per table and numbered sub-headings, as in the thesis."""
    start = text.index("\n## 4.")
    end = text.index("\n## 5.")
    head, body, tail = text[:start], text[start:end], text[end:]
    parts = re.split(r"(?m)^(### 4\.\d+ .*)$", body)
    out = [parts[0].rstrip()]
    n_table = 0

    def caption(title):
        nonlocal n_table
        n_table += 1
        return f"ตารางที่ 4.{n_table} {title}"

    for heading, chunk in zip(parts[1::2], parts[2::2]):
        m = re.match(r"### (4\.\d+) (.*?) — (UC-\d+)$", heading)
        num, name, code = m.groups()
        uc = f"{code} {name}"
        out.append(heading)
        sub = 0
        blocks = split_blocks(chunk)
        label = None
        for kind, value in blocks:
            if kind == "text" and value.strip() in SUB_LABELS:
                label = value.strip()
                continue
            if kind == "text":
                out.append(value)
                continue
            rows = value
            if rows[0][:2] == ["หัวข้อ", "รายละเอียด"]:
                info = {r[0]: r[1] for r in rows[1:]}
                level, _, source = info["ระดับความสำคัญ / ที่มา"].partition(" · ")
                out.append(caption(f"ระดับความสำคัญและที่มาของ {uc}"))
                out.append(md_table([["ระดับความสำคัญ", "ที่มาและความครอบคลุม"], [level, source]]))
                out.append(caption(f"รายละเอียดของ {uc}"))
                out.append(md_table([["หัวข้อ", "รายละเอียด"]] + [[k, info[k]] for k in DETAIL_ROWS if k in info]))
                for key in ("เงื่อนไขก่อน", "เงื่อนไขหลังสำเร็จ"):
                    if key in info:
                        sub += 1
                        out.append(f"#### {num}.{sub} {key}")
                        out.append(info[key])
                continue
            heading_text, cap = SUB_LABELS[label]
            if heading_text:
                sub += 1
                out.append(f"#### {num}.{sub} {heading_text}")
            out.append(caption(cap.format(uc=uc)))
            out.append(md_table(rows))
            label = None
    return head + "\n\n" + "\n\n".join(out) + "\n" + tail


def uat_section(text):
    """Section 14: the 9-column UAT table does not fit a portrait page at 12 pt. Split it into
    the scenarios (14.1) and a record sheet for date, result and notes (14.2); the sign-off
    table becomes 14.3. Everything stays portrait, so no half-empty page before a landscape one."""
    start = text.index("\n## 14.")
    head, body = text[:start], text[start:]
    blocks = split_blocks(body)
    out = []
    for kind, value in blocks:
        if kind == "text":
            value = value.replace("ตารางที่ 14.2", "ตารางที่ 14.3")
            value = value.replace("ช่องวันที่ ผล และหมายเหตุ เว้นไว้กรอกระหว่างการทดสอบ",
                                  "ผลการทดสอบบันทึกในตารางที่ 14.2 และลงนามในตารางที่ 14.3")
            out.append(value)
            continue
        rows = value
        if len(rows[0]) == 9:
            out.append(md_table([r[:6] for r in rows]))
            out.append("ตารางที่ 14.2 บันทึกผลการทดสอบการยอมรับโดยผู้ใช้")
            out.append(md_table([["รหัส", "วันที่ทดสอบ", "ผล (ผ่าน/ไม่ผ่าน)", "หมายเหตุ"]] + [[r[0], "", "", ""] for r in rows[1:]]))
        else:
            out.append(md_table(rows))
    return head + "\n\n" + "\n\n".join(out) + "\n"


def prepare_markdown(text: str) -> str:
    lines = [l for l in text.split("\n") if not l.endswith("\\")]  # diagram placeholder text
    out = "\n".join(lines)

    def thai_date(m):
        return f"{int(m.group(2))} {THAI_MONTHS[EN_MONTHS.index(m.group(1))]} {int(m.group(3)) + 543}"

    out = re.sub(r"^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d+), (\d{4})$", thai_date, out, flags=re.M)
    out = use_case_section(out)
    out = uat_section(out)
    out = out.replace(" · ", " ")  # no bullet-like separators in running text
    return out


# ------------------------------------------------------------------ heading geometry
def ttf_advance(path):
    """Advance widths (in em) of the characters a TrueType font maps, read from cmap + hmtx."""
    data = Path(path).read_bytes()
    num = struct.unpack(">H", data[4:6])[0]
    tables = {}
    for i in range(num):
        tag, _c, off, ln = struct.unpack(">4sIII", data[12 + 16 * i: 28 + 16 * i])
        tables[tag.decode("latin-1")] = off
    upm = struct.unpack(">H", data[tables["head"] + 18: tables["head"] + 20])[0]
    n_hm = struct.unpack(">H", data[tables["hhea"] + 34: tables["hhea"] + 36])[0]
    hm = tables["hmtx"]
    adv = [struct.unpack(">H", data[hm + 4 * i: hm + 4 * i + 2])[0] for i in range(n_hm)]
    cm = tables["cmap"]
    nsub = struct.unpack(">H", data[cm + 2: cm + 4])[0]
    sub = None
    for i in range(nsub):
        pid, eid, off = struct.unpack(">HHI", data[cm + 4 + 8 * i: cm + 12 + 8 * i])
        if pid == 3 and eid == 1:
            sub = cm + off
    seg2 = struct.unpack(">H", data[sub + 6: sub + 8])[0]
    ends = struct.unpack(f">{seg2 // 2}H", data[sub + 14: sub + 14 + seg2])
    starts = struct.unpack(f">{seg2 // 2}H", data[sub + 16 + seg2: sub + 16 + 2 * seg2])
    deltas = struct.unpack(f">{seg2 // 2}h", data[sub + 16 + 2 * seg2: sub + 16 + 3 * seg2])
    ro_at = sub + 16 + 3 * seg2
    ranges = struct.unpack(f">{seg2 // 2}H", data[ro_at: ro_at + seg2])
    widths = {}
    for k, (s, e, d, r) in enumerate(zip(starts, ends, deltas, ranges)):
        for c in range(s, min(e, 0xFFFE) + 1):
            if r == 0:
                g = (c + d) & 0xFFFF
            else:
                at = ro_at + 2 * k + r + 2 * (c - s)
                g = struct.unpack(">H", data[at: at + 2])[0]
                g = (g + d) & 0xFFFF if g else 0
            if g:
                widths[chr(c)] = adv[min(g, n_hm - 1)] / upm
    return widths


BOLD_FONT = Path.home() / "Library/Fonts/THSarabunNew Bold.ttf"
BOLD_W = ttf_advance(BOLD_FONT) if BOLD_FONT.exists() else {}


def bold_width(text):
    """Width in pt of text set in TH Sarabun New Bold 16 pt."""
    return sum(BOLD_W.get(c, 0.5) for c in text) * BODY_PT


# ------------------------------------------------------------------ run/paragraph helpers
def set_run_font(run, size_pt, bold=None):
    run.font.name = FONT
    run.font.size = Pt(size_pt)
    rpr = run._element.get_or_add_rPr()
    fonts = rpr.find(qn("w:rFonts"))
    if fonts is None:
        fonts = OxmlElement("w:rFonts")
        rpr.insert(0, fonts)
    for attr in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        fonts.set(qn(attr), FONT)
    szcs = rpr.find(qn("w:szCs"))
    if szcs is None:
        szcs = OxmlElement("w:szCs")
        rpr.append(szcs)
    szcs.set(qn("w:val"), str(int(size_pt * 2)))
    if bold is not None:
        run.font.bold = bold
        bcs = rpr.find(qn("w:bCs"))
        if bcs is None:
            bcs = OxmlElement("w:bCs")
            rpr.append(bcs)
        bcs.set(qn("w:val"), "1" if bold else "0")


def thai_distribute(paragraph):
    ppr = paragraph._element.get_or_add_pPr()
    jc = ppr.find(qn("w:jc"))
    if jc is None:
        jc = OxmlElement("w:jc")
        ppr.append(jc)
    jc.set(qn("w:val"), "thaiDistribute")


def tight(paragraph, before=0, after=0):
    pf = paragraph.paragraph_format
    pf.space_before = Pt(before) if not hasattr(before, "pt") else before
    pf.space_after = Pt(after) if not hasattr(after, "pt") else after
    pf.line_spacing = 1.0
    pf.widow_control = True


def style_fonts(doc):
    for name in ("Normal", "Body Text", "First Paragraph", "Compact", "Title", "Subtitle", "Date",
                 "Heading 1", "Heading 2", "Heading 3", "Heading 4", "Image Caption", "Table Caption",
                 "Captioned Figure"):
        try:
            st = doc.styles[name]
        except KeyError:
            continue
        st.font.name = FONT
        st.font.size = Pt(BODY_PT)
        st.font.color.rgb = None
        st.font.italic = False
        rpr = st.element.get_or_add_rPr()
        fonts = rpr.find(qn("w:rFonts"))
        if fonts is None:
            fonts = OxmlElement("w:rFonts")
            rpr.insert(0, fonts)
        for attr in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
            fonts.set(qn(attr), FONT)
        for theme_attr in ("w:asciiTheme", "w:hAnsiTheme", "w:cstheme", "w:eastAsiaTheme"):
            if fonts.get(qn(theme_attr)) is not None:
                del fonts.attrib[qn(theme_attr)]
        szcs = rpr.find(qn("w:szCs"))
        if szcs is None:
            szcs = OxmlElement("w:szCs")
            rpr.append(szcs)
        szcs.set(qn("w:val"), str(BODY_PT * 2))
        color = rpr.find(qn("w:color"))
        if color is not None:
            rpr.remove(color)


def page_setup(doc):
    for s in doc.sections:
        s.page_width, s.page_height = Inches(PAGE_W), Inches(PAGE_H)
        s.top_margin, s.left_margin = Inches(1.5), Inches(1.5)
        s.right_margin, s.bottom_margin = Inches(1.0), Inches(1.0)
        s.header_distance = Inches(1.0)
        s.footer_distance = Inches(0.5)
        s.different_first_page_header_footer = True
        p = s.header.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        run = p.add_run()
        for kind, text in (("begin", None), (None, "PAGE"), ("end", None)):
            if kind:
                el = OxmlElement("w:fldChar")
                el.set(qn("w:fldCharType"), kind)
            else:
                el = OxmlElement("w:instrText")
                el.set(qn("xml:space"), "preserve")
                el.text = text
            run._element.append(el)
        set_run_font(run, BODY_PT)


# ------------------------------------------------------------------ tables
def table_borders(table):
    tblpr = table._element.tblPr
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        b = OxmlElement(f"w:{edge}")
        b.set(qn("w:val"), "single")
        b.set(qn("w:sz"), "4")
        b.set(qn("w:color"), "000000")
        borders.append(b)
    for tag in ("w:tblBorders", "w:tblCellMar"):
        old = tblpr.find(qn(tag))
        if old is not None:
            tblpr.remove(old)
    tblpr.append(borders)
    mar = OxmlElement("w:tblCellMar")
    for edge, twips in (("top", 20), ("left", 85), ("bottom", 20), ("right", 85)):
        e = OxmlElement(f"w:{edge}")
        e.set(qn("w:w"), str(twips))
        e.set(qn("w:type"), "dxa")
        mar.append(e)
    tblpr.append(mar)
    width = tblpr.find(qn("w:tblW"))
    if width is None:
        width = OxmlElement("w:tblW")
        tblpr.append(width)
    width.set(qn("w:type"), "pct")
    width.set(qn("w:w"), "5000")


def shade(cell, fill):
    tcpr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    tcpr.append(shd)


LANDSCAPE_COLUMNS = 8  # tables this wide go on landscape pages (manual 3.6.1 allows it)


def column_widths(table, text_width=TEXT_WIDTH):
    """Share the text width by how much each column holds (longest line, capped)."""
    cols = len(table.columns)
    weights, floors = [], []
    for c in range(cols):
        texts = [row.cells[c].text for row in table.rows if c < len(row.cells)]
        lengths = [len(t) for t in texts]
        longest = max(lengths or [1])
        average = sum(lengths) / max(len(lengths), 1)
        weights.append(max(4, min(60, (longest + 2 * average) / 3)))
        token = max((len(w) for t in texts for w in t.split()), default=1)
        floors.append(Inches(0.2 + 0.075 * min(token, 14)))
    spare = text_width - sum(floors)
    total = sum(weights)
    widths = [int(f + max(spare, 0) * w / total) for f, w in zip(floors, weights)]
    tblpr = table._element.tblPr
    layout = OxmlElement("w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    tblpr.append(layout)
    grid = table._element.find(qn("w:tblGrid"))
    for gc, w in zip(grid.findall(qn("w:gridCol")), widths):
        gc.set(qn("w:w"), str(int(w / 635)))  # EMU -> twips
    for row in table.rows:
        for cell, w in zip(row.cells, widths):
            cell.width = w


def short_column(table, c):
    body = [row.cells[c].text.strip() for row in table.rows[1:]]
    return body and max(len(t) for t in body) <= 6 and all(" " not in t for t in body)


def blank_share(table):
    cells = [c.text.strip() for row in table.rows[1:] for c in row.cells]
    return sum(1 for c in cells if not c) / max(len(cells), 1)


def format_tables(doc):
    for table in doc.tables:
        fill_in = blank_share(table) >= 0.5
        table.alignment = WD_TABLE_ALIGNMENT.CENTER
        table_borders(table)
        wide = len(table.columns) >= LANDSCAPE_COLUMNS
        column_widths(table, Inches(PAGE_H - 2.5) if wide else TEXT_WIDTH)
        centred = {c for c in range(len(table.columns)) if short_column(table, c)}
        whole = len(table.rows) <= (6 if fill_in else 4)  # manual 3.6.1: keep short tables on one page
        for r_i, row in enumerate(table.rows):
            trpr = row._tr.get_or_add_trPr()
            if r_i == 0:
                trpr.append(OxmlElement("w:tblHeader"))
            trpr.append(OxmlElement("w:cantSplit"))
            if fill_in and r_i > 0:
                trh = OxmlElement("w:trHeight")
                trh.set(qn("w:val"), "500")  # 25 pt: room to write by hand
                trh.set(qn("w:hRule"), "atLeast")
                trpr.append(trh)
            for c_i, cell in enumerate(row.cells):
                if r_i == 0:
                    shade(cell, "E7E6E6")
                if r_i == 0 or fill_in:
                    cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
                for p in cell.paragraphs:
                    tight(p)
                    p.paragraph_format.first_line_indent = Inches(0)
                    p.paragraph_format.left_indent = Inches(0)
                    p.paragraph_format.keep_with_next = whole and r_i < len(table.rows) - 1
                    p.alignment = WD_ALIGN_PARAGRAPH.CENTER if (r_i == 0 or c_i in centred) else WD_ALIGN_PARAGRAPH.LEFT
                    for run in p.runs:
                        set_run_font(run, TABLE_PT, bold=True if r_i == 0 else None)


# ------------------------------------------------------------------ body
def label_runs(paragraph, pattern, size=BODY_PT):
    """Make the leading 'ตารางที่ x.y' / 'รูปที่ x.y' bold and the rest regular."""
    text = paragraph.text
    m = pattern.match(text)
    for r in list(paragraph.runs):
        r._element.getparent().remove(r._element)
    head = paragraph.add_run(m.group(0))
    set_run_font(head, size, bold=True)
    tail = paragraph.add_run(text[m.end():])
    set_run_font(tail, size, bold=False)


def prev_is_table(paragraph):
    prv = paragraph._element.getprevious()
    return prv is not None and prv.tag == qn("w:tbl")


def fit_image(p, max_w=TEXT_WIDTH, max_h=TEXT_HEIGHT - Inches(0.9)):
    for ext_tag in ("wp:extent", "a:ext"):
        for ext in p._element.findall(".//" + qn(ext_tag)):
            cx, cy = int(ext.get("cx")), int(ext.get("cy"))
            k = min(1.0, max_w / cx, max_h / cy)
            ext.set("cx", str(int(cx * k)))
            ext.set("cy", str(int(cy * k)))


def format_body(doc):
    # manual 3.5.2/3.5.4: main headings flush left, paragraphs under them 0.5"; a sub-heading
    # starts 0.5" in or under the first letter of its parent's text, and so does its paragraph
    child = {2: Inches(0.5)}   # where the next level (heading or paragraph) starts
    para = Inches(0.5)
    titles = 0
    for p in doc.paragraphs:
        style = p.style.name
        text = p.text.strip()
        tight(p)
        has_image = bool(p._element.findall(".//" + qn("w:drawing")))
        if style in ("Heading 1", "Title") or (style == "Heading 2" and titles == 1 and not re.match(r"\d", text)):
            titles += 1
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.keep_with_next = True
            for r in p.runs:
                set_run_font(r, 18, bold=True)
            continue
        if style == "Date" or (text and titles >= 1 and re.match(r"^\d+ \S+ \d{4}$", text)):
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            tight(p, before=6, after=0)
            for r in p.runs:
                set_run_font(r, BODY_PT)
            continue
        if style in ("Heading 2", "Heading 3", "Heading 4"):
            level = int(style[-1])
            left = 0 if level == 2 else child[level - 1]
            text_start = left + Pt(bold_width(text.split()[0] + " "))
            child[level] = Inches(0.5) if level == 2 else text_start
            para = child[level]
            p.paragraph_format.left_indent = left
            p.paragraph_format.first_line_indent = Inches(0)
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT
            # manual 3.5.2: one blank line before a main heading; smaller gaps further down
            before = {"Heading 2": LINE, "Heading 3": LINE, "Heading 4": Pt(8)}[style]
            tight(p, before=before)
            p.paragraph_format.keep_with_next = True
            p.paragraph_format.keep_together = True
            for r in p.runs:
                set_run_font(r, BODY_PT, bold=True)
            continue
        if has_image:
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.first_line_indent = Inches(0)
            p.paragraph_format.left_indent = Inches(0)
            p.paragraph_format.keep_with_next = True
            tight(p, before=Pt(10))
            fit_image(p)
            continue
        if CAPTION_FIGURE.match(text):
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.first_line_indent = Inches(0)
            p.paragraph_format.left_indent = Inches(0)
            label_runs(p, CAPTION_FIGURE)
            tight(p, before=Pt(4), after=Pt(10))
            continue
        if CAPTION_TABLE.match(text):
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT
            p.paragraph_format.first_line_indent = Inches(0)
            p.paragraph_format.left_indent = Inches(0)
            p.paragraph_format.keep_with_next = True
            label_runs(p, CAPTION_TABLE)
            tight(p, before=Pt(14) if prev_is_table(p) else Pt(8), after=Pt(2))
            continue
        if not text:
            continue
        thai_distribute(p)
        p.paragraph_format.first_line_indent = para
        p.paragraph_format.left_indent = Inches(0)
        p.paragraph_format.keep_with_next = False
        tight(p, before=Pt(14) if prev_is_table(p) else 0)
        for r in p.runs:
            set_run_font(r, BODY_PT)
    # headings straight after a table get the same breathing room as text does
    for p in doc.paragraphs:
        if prev_is_table(p) and p.style.name.startswith("Heading"):
            p.paragraph_format.space_before = max(p.paragraph_format.space_before or 0, Pt(14))


# ------------------------------------------------------------------ sections (landscape table)
def section_break(paragraph_el, body_sectpr, landscape):
    """End a section at this paragraph, copying the document's page setup."""
    sect = copy.deepcopy(body_sectpr)
    title = sect.find(qn("w:titlePg"))
    if title is not None:
        sect.remove(title)
    pg = sect.find(qn("w:pgSz"))
    mar = sect.find(qn("w:pgMar"))
    w, h = int(pg.get(qn("w:w"))), int(pg.get(qn("w:h")))
    if landscape:
        pg.set(qn("w:w"), str(max(w, h)))
        pg.set(qn("w:h"), str(min(w, h)))
        pg.set(qn("w:orient"), "landscape")
        # keep the binding margin (1.5") on the side that is on the left of the bound book
        top, left, right, bottom = (mar.get(qn(f"w:{k}")) for k in ("top", "left", "right", "bottom"))
        mar.set(qn("w:top"), right)
        mar.set(qn("w:bottom"), left)
        mar.set(qn("w:left"), top)
        mar.set(qn("w:right"), bottom)
    ppr = paragraph_el.find(qn("w:pPr"))
    if ppr is None:
        ppr = OxmlElement("w:pPr")
        paragraph_el.insert(0, ppr)
    ppr.append(sect)


def landscape_wide_tables(doc):
    """A wide table and everything after it (the short end of the document) go landscape."""
    body = doc.element.body
    body_sectpr = body.find(qn("w:sectPr"))
    wide = [t for t in doc.tables if len(t.columns) >= LANDSCAPE_COLUMNS]
    if not wide:
        return
    tbl = wide[0]._element
    caption = tbl.getprevious()
    before = caption.getprevious()
    if before is None or before.tag != qn("w:p"):
        before = OxmlElement("w:p")
        caption.addprevious(before)
    if before.find(qn("w:pPr")) is not None and before.find(qn("w:pPr")).find(qn("w:sectPr")) is not None:
        return
    # the paragraph before the caption ends the portrait section; it must be an empty one
    empty = OxmlElement("w:p")
    caption.addprevious(empty)
    section_break(empty, body_sectpr, landscape=False)
    # the rest of the document is landscape: change the final section's page setup
    pg = body_sectpr.find(qn("w:pgSz"))
    mar = body_sectpr.find(qn("w:pgMar"))
    w, h = int(pg.get(qn("w:w"))), int(pg.get(qn("w:h")))
    pg.set(qn("w:w"), str(max(w, h)))
    pg.set(qn("w:h"), str(min(w, h)))
    pg.set(qn("w:orient"), "landscape")
    top, left, right, bottom = (mar.get(qn(f"w:{k}")) for k in ("top", "left", "right", "bottom"))
    mar.set(qn("w:top"), right)
    mar.set(qn("w:bottom"), left)
    mar.set(qn("w:left"), top)
    mar.set(qn("w:right"), bottom)
    title = body_sectpr.find(qn("w:titlePg"))
    if title is not None:
        body_sectpr.remove(title)
    # landscape tables use the wider text width
    for t in wide:
        column_widths(t, Inches(PAGE_H - 2.5))


# ------------------------------------------------------------------ PDF + page geometry
def render_pdf():
    """LibreOffice draws Word's "thaiDistribute" (กระจายแบบไทย) as left aligned, so the PDF is made
    from a copy whose paragraphs are justified; the .docx keeps thaiDistribute for Word."""
    with tempfile.TemporaryDirectory() as tmp:
        copy_docx = Path(tmp) / OUT.name
        with zipfile.ZipFile(OUT) as src, zipfile.ZipFile(copy_docx, "w", zipfile.ZIP_DEFLATED) as dst:
            for item in src.infolist():
                data = src.read(item.filename)
                if item.filename == "word/document.xml":
                    data = data.replace(b'w:val="thaiDistribute"', b'w:val="both"')
                dst.writestr(item, data)
        subprocess.run(["soffice", "--headless", "--convert-to", "pdf", "--outdir", tmp, str(copy_docx)],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        shutil.move(str(copy_docx.with_suffix(".pdf")), str(PDF))
    text = subprocess.run(["pdftotext", "-layout", str(PDF), "-"], check=True,
                          capture_output=True, text=True).stdout
    return [re.sub(r"\s+", "", page) for page in text.split("\f")]


def page_lines():
    """Per page: (page height, [(yMin, yMax, line text)]) for body text, page number left out."""
    html = subprocess.run(["pdftotext", "-bbox-layout", str(PDF), "-"], check=True,
                          capture_output=True, text=True).stdout
    pages = []
    for pg in re.finditer(r'<page width="([\d.]+)" height="([\d.]+)">(.*?)</page>', html, re.S):
        h = float(pg.group(2))
        lines = []
        for ln in re.finditer(r'<line xMin="[\d.]+" yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)">(.*?)</line>', pg.group(3), re.S):
            words = re.findall(r">([^<]*)</word>", ln.group(3))
            y0, y1 = float(ln.group(1)), float(ln.group(2))
            if y1 < 100:  # running header (page number)
                continue
            lines.append((y0, y1, " ".join(words)))
        lines.sort()
        pages.append((h, lines))
    return pages


def squash(text):
    return re.sub(r"\s+", "", text)


def row_keys(tr):
    """Short pieces of a row's first two cells, as they appear in the page text."""
    cells = tr.findall(qn("w:tc"))
    texts = [squash("".join(t.text or "" for t in c.iter(qn("w:t")))) for c in cells[:2]]
    return [t[:10] for t in texts if t]


def norm(text):
    return text.replace("\u0e4d\u0e32", "\u0e33")  # SARA AM as the PDF text layer may spell it


def captioned_tables(doc):
    out = []
    for tbl in doc.element.body.iter(qn("w:tbl")):
        cap = tbl.getprevious()
        if cap is None or cap.tag != qn("w:p"):
            continue
        text = "".join(t.text or "" for t in cap.iter(qn("w:t")))
        if CAPTION_TABLE.match(text):
            out.append((cap, tbl, text))
    return out


def split_one_spanning_table(doc, pages, done):
    """Split the first captioned table that crosses a page; return True if one was split."""
    seen = {}
    for cap, tbl, text in captioned_tables(doc):
        cap_key = squash(text)
        nth = seen.get(cap_key, 0)
        seen[cap_key] = nth + 1
        if (cap_key, nth) in done:
            continue
        hits = [i for i, p in enumerate(pages) if cap_key in p]
        page = hits[nth] if nth < len(hits) else None
        rows = tbl.findall(qn("w:tr"))
        if page is None or len(rows) < 3:
            done.add((cap_key, nth))
            continue
        # only the text below the caption counts: the paragraph above may share words with a row
        after = norm(pages[page])
        after = after[after.find(norm(cap_key)) + len(cap_key):]
        split_at = None
        for i, tr in enumerate(rows[1:], start=1):
            keys = [norm(k) for k in row_keys(tr)]
            if keys and not all(k in after for k in keys):
                split_at = i
                break
        done.add((cap_key, nth))
        if split_at is None or split_at < 2:
            continue
        rest = copy.deepcopy(tbl)
        for tr in tbl.findall(qn("w:tr"))[split_at:]:
            tbl.remove(tr)
        for tr in rest.findall(qn("w:tr"))[1:split_at]:
            rest.remove(tr)
        new_cap = copy.deepcopy(cap)
        base = re.sub(r"\s*\(ต่อ\)$", "", text)
        runs = new_cap.findall(qn("w:r"))
        for r in runs[1:]:
            new_cap.remove(r)
        head_text = CAPTION_TABLE.match(base).group(0)
        runs[0].find(qn("w:t")).text = head_text
        tail = copy.deepcopy(runs[0])
        tail_t = tail.find(qn("w:t"))
        tail_t.text = base[len(head_text):] + " (ต่อ)"
        tail_t.set(qn("xml:space"), "preserve")
        for b in tail.iter(qn("w:b")):
            b.set(qn("w:val"), "0")
        for b in tail.iter(qn("w:bCs")):
            b.set(qn("w:val"), "0")
        new_cap.append(tail)
        ppr = new_cap.find(qn("w:pPr"))
        sp = ppr.find(qn("w:spacing"))
        if sp is not None:
            sp.set(qn("w:before"), "0")
        ppr.insert(0, OxmlElement("w:pageBreakBefore"))
        tbl.addnext(new_cap)
        new_cap.addnext(rest)
        return True
    return False


# ------------------------------------------------------------------ floats
def is_heading(el):
    ps = el.find(qn("w:pPr"))
    st = ps.find(qn("w:pStyle")) if ps is not None else None
    return st is not None and st.get(qn("w:val"), "").startswith("Heading")


def heading_level(el):
    ps = el.find(qn("w:pPr")).find(qn("w:pStyle")).get(qn("w:val"))
    return int(re.sub(r"\D", "", ps) or 9)


def el_text(el):
    return "".join(t.text or "" for t in el.iter(qn("w:t")))


def figure_units(doc):
    """[(caption text, image paragraph element, caption element)] in document order."""
    out = []
    for p in doc.element.body.iter(qn("w:p")):
        text = el_text(p)
        if CAPTION_FIGURE.match(text):
            img = p.getprevious()
            if img is not None and img.findall(".//" + qn("w:drawing")):
                out.append((CAPTION_FIGURE.match(text).group(0), img, p))
    return out


def next_unit(el):
    """The block after el that can move as one piece: a paragraph, a caption with its table,
    or a heading with the unit after it. None at a top-level heading, a figure or the end."""
    nxt = el.getnext()
    if nxt is None or nxt.tag != qn("w:p"):
        return None
    if nxt.find(qn("w:pPr")) is not None and nxt.find(qn("w:pPr")).find(qn("w:sectPr")) is not None:
        return None
    if nxt.findall(".//" + qn("w:drawing")):
        return None
    if is_heading(nxt):
        if heading_level(nxt) <= 2:
            return None
        rest = next_unit(nxt)
        return [nxt] + rest if rest else None
    text = el_text(nxt)
    if CAPTION_TABLE.match(text):
        tbl = nxt.getnext()
        return [nxt, tbl] if tbl is not None and tbl.tag == qn("w:tbl") else None
    if not text.strip():
        return None
    return [nxt]


TOP_Y = 108.0          # first text line of a page: 1.5" top margin
MAX_SHRINK = 0.22      # a figure may lose at most this share of its height to fit a page


def figure_gaps(min_gap=60):
    """Figures that start a page (only headings above them) after a page that ends early.
    Returns [(label, gap on the page before, height the figure page needs up to its caption)]."""
    pages = page_lines()
    found = []
    for i in range(1, len(pages)):
        _h, lines = pages[i]
        for y0, y1, text in lines:
            m = re.match(r"รูปที่\s*(\d+\.\d+)", text)
            if m:
                ph, prev = pages[i - 1]
                if prev:
                    gap = (ph - 72) - prev[-1][1]
                    if gap >= min_gap:
                        lead = 20 if lines[0][2] != text else 10   # heading / image space above
                        found.append((f"รูปที่ {m.group(1)}", gap, y1 - TOP_Y + 6 + lead))
                break
            if not re.match(r"^\d+(\.\d+)*\.?\s", text):  # body text first: figure not at the top
                break
    return found


def badness():
    """Unused space at the bottom of every page but the last, counting only real gaps."""
    pages = page_lines()
    return sum(max(0.0, (h - 72) - lines[-1][1] - 50) for h, lines in pages[:-1] if lines)


def image_height(img):
    return int(img.find(".//" + qn("wp:extent")).get("cy")) / 12700.0


def scale_image(img, k):
    for tag in ("wp:extent", "a:ext"):
        for ext in img.findall(".//" + qn(tag)):
            ext.set("cx", str(int(int(ext.get("cx")) * k)))
            ext.set("cy", str(int(int(ext.get("cy")) * k)))


def find_figure(doc, label):
    for cap_text, img, cap in figure_units(doc):
        if cap_text == label:
            return img, cap
    return None, None


def prev_unit(img):
    """The block just before a figure that can trade places with it: a paragraph or a caption
    with its table. None at a heading, another figure or a section break."""
    prv = img.getprevious()
    if prv is None:
        return None
    if prv.tag == qn("w:tbl"):
        cap = prv.getprevious()
        if cap is not None and CAPTION_TABLE.match(el_text(cap)) and cap.find(".//" + qn("w:pageBreakBefore")) is None:
            return [cap, prv]
        return None
    if prv.tag != qn("w:p") or is_heading(prv) or prv.findall(".//" + qn("w:drawing")):
        return None
    if CAPTION_FIGURE.match(el_text(prv)) or not el_text(prv).strip():
        return None
    return [prv]


def apply_op(doc, op):
    """One figure decision: ("scale", label, k) | ("float", label) | ("up", label)."""
    img, cap = find_figure(doc, op[1])
    if img is None:
        return False
    if op[0] == "scale":
        scale_image(img, op[2])
        return True
    if op[0] == "float":
        unit = next_unit(cap)
        if not unit:
            return False
        for el in unit:
            img.addprevious(el)
        return True
    if op[0] == "up":
        unit = prev_unit(img)
        if not unit:
            return False
        for el in unit:
            cap.addnext(el) if el is unit[0] else unit[0].addnext(el)
        return True
    return False


def candidates(doc, label, gap, needed, h0, used, margin=8):
    img, cap = find_figure(doc, label)
    out = []
    h = image_height(img)
    cut = needed - gap + margin   # the space above a heading or image and below the caption
    if 0 < cut and h - cut >= h0 * (1 - MAX_SHRINK):
        out.append(("scale", label, (h - cut) / h))
    if next_unit(cap) and ("float", label) not in used:
        out.append(("float", label))
    if prev_unit(img) and ("up", label) not in used:
        out.append(("up", label))
    return out


def settle_figures(doc, ops, max_rounds=14, margin=8, used=None, heights=None):
    used = set() if used is None else used
    heights = {} if heights is None else heights
    """Greedy: for the first figure that leaves the page before it short, try each way of fixing
    it, render, and keep the one that leaves the least unused space overall."""
    stuck = set()
    doc.save(str(OUT))
    render_pdf()
    best = badness()
    for _ in range(max_rounds):
        todo = [g for g in figure_gaps() if g[0] not in stuck]
        if not todo:
            break
        label, gap, needed = todo[0]
        img, _cap = find_figure(doc, label)
        heights.setdefault(label, image_height(img))
        base = io.BytesIO()
        doc.save(base)
        winner = None
        for op in candidates(doc, label, gap, needed, heights[label], used, margin):
            trial = Document(io.BytesIO(base.getvalue()))
            if not apply_op(trial, op):
                continue
            trial.save(str(OUT))
            render_pdf()
            score = badness()
            if score < best - 20:
                best, winner = score, op
        if winner is None:
            stuck.add(label)
            continue
        apply_op(doc, winner)
        ops.append(winner)
        if winner[0] != "scale":
            used.add(winner[:2])
        print(f"  {label}: {winner[0]} (gap {gap:.0f} pt) -> unused space {best:.0f} pt")
    doc.save(str(OUT))
    render_pdf()
    return doc


def add_continued_captions(doc, max_rounds=60):
    """Manual 3.6.5: a table that runs onto the next page repeats as 'ตารางที่ x.y ... (ต่อ)'."""
    done = set()
    for _ in range(max_rounds):
        doc.save(str(OUT))
        pages = render_pdf()
        if not split_one_spanning_table(doc, pages, done):
            return
        print("  split a table across pages")


def fresh_document():
    md = prepare_markdown(SRC.read_text(encoding="utf-8"))
    with tempfile.TemporaryDirectory() as tmp:
        tmp_md = Path(tmp) / "srs.md"
        tmp_md.write_text(md, encoding="utf-8")
        subprocess.run(["pandoc", str(tmp_md), "-f", "gfm", "-o", str(OUT),
                        f"--resource-path={DOCS}"], check=True)
    doc = Document(str(OUT))
    style_fonts(doc)
    page_setup(doc)
    format_body(doc)
    format_tables(doc)
    landscape_wide_tables(doc)
    return doc


def main():
    ops, used, heights = [], set(), {}
    for _attempt in range(3):
        doc = fresh_document()
        for op in ops:
            apply_op(doc, op)
        doc = settle_figures(doc, ops, used=used, heights=heights)
        add_continued_captions(doc)
        # the "(ต่อ)" captions add lines and can push a figure off its page again; decide on the
        # split document, then rebuild so the tables split in the right places
        found = []
        settle_figures(doc, found, max_rounds=4, used=used, heights=heights)
        if not found:
            break
        ops += found
        print("  rebuilding with", found)
    else:
        doc = fresh_document()
        for op in ops:
            apply_op(doc, op)
        add_continued_captions(doc)
        doc.save(str(OUT))
        render_pdf()
    print("wrote", OUT, "and", PDF, "unused space", round(badness()), "pt")


if __name__ == "__main__":
    main()
