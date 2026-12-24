"""Build docs/SRS-FactoryCheck.docx (and .pdf via LibreOffice) from docs/SRS-FactoryCheck.md
in the faculty thesis-manual format (คู่มือปริญญานิพนธ์ 2568):
TH Sarabun New 16 pt body, 12 pt tables, Thai distributed justification,
margins top/left 1.5", right/bottom 1", page number top-right 1" from the top edge.

Usage: python3 scripts/build-srs-docx.py   (needs pandoc, python-docx, soffice)
"""
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
SRC = DOCS / "SRS-FactoryCheck.md"
OUT = DOCS / "SRS-FactoryCheck.docx"
FONT = "TH Sarabun New"
TEXT_WIDTH = Inches(8.27 - 1.5 - 1.0)
THAI_MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม",
               "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"]
EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def prepare_markdown(text: str) -> str:
    lines = [l for l in text.split("\n") if not l.endswith("\\")]  # diagram placeholder text
    out = "\n".join(lines)

    def thai_date(m):
        return f"{int(m.group(2))} {THAI_MONTHS[EN_MONTHS.index(m.group(1))]} {int(m.group(3)) + 543}"

    out = re.sub(r"^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d+), (\d{4})$", thai_date, out, flags=re.M)
    return out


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


def tight(paragraph, before=0):
    pf = paragraph.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(0)
    pf.line_spacing = 1.0


def style_fonts(doc):
    for name in ("Normal", "Body Text", "First Paragraph", "Compact", "Title", "Subtitle", "Date",
                 "Heading 1", "Heading 2", "Heading 3", "Heading 4", "Image Caption", "Table Caption"):
        try:
            st = doc.styles[name]
        except KeyError:
            continue
        st.font.name = FONT
        st.font.size = Pt(16)
        st.font.color.rgb = None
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
        szcs.set(qn("w:val"), "32")
        color = rpr.find(qn("w:color"))
        if color is not None:
            rpr.remove(color)


def page_setup(doc):
    for s in doc.sections:
        s.page_width, s.page_height = Inches(8.27), Inches(11.69)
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
        set_run_font(run, 16)


def table_borders(table):
    tblpr = table._element.tblPr
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        b = OxmlElement(f"w:{edge}")
        b.set(qn("w:val"), "single")
        b.set(qn("w:sz"), "4")
        b.set(qn("w:color"), "000000")
        borders.append(b)
    old = tblpr.find(qn("w:tblBorders"))
    if old is not None:
        tblpr.remove(old)
    tblpr.append(borders)
    width = tblpr.find(qn("w:tblW"))
    if width is None:
        width = OxmlElement("w:tblW")
        tblpr.append(width)
    width.set(qn("w:type"), "pct")
    width.set(qn("w:w"), "5000")


LANDSCAPE_COLUMNS = 8  # tables this wide go on a landscape page (manual 3.6.1 allows it)


def section_break(paragraph_el, body_sectpr, landscape):
    """End a section at this paragraph, copying the document's page setup."""
    import copy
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
    body_sectpr = doc.element.body.find(qn("w:sectPr"))
    for table in doc.tables:
        if len(table.columns) < LANDSCAPE_COLUMNS:
            continue
        tbl = table._element
        caption = tbl.getprevious()
        before = caption.getprevious() if caption is not None else None
        if before is None or before.tag != qn("w:p"):
            before = OxmlElement("w:p")
            caption.addprevious(before)
        section_break(before, body_sectpr, landscape=False)
        after = tbl.getnext()
        if after is None or after.tag != qn("w:p"):
            after = OxmlElement("w:p")
            tbl.addnext(after)
        section_break(after, body_sectpr, landscape=True)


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
        # never narrower than the longest unbreakable token (e.g. "FR-02", "ผล (ผ่าน/ไม่ผ่าน)" words)
        token = max((len(w) for t in texts for w in t.split()), default=1)
        floors.append(Inches(0.15 + 0.085 * min(token, 12)))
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


def format_tables(doc):
    for table in doc.tables:
        table.alignment = WD_TABLE_ALIGNMENT.CENTER
        table_borders(table)
        wide = len(table.columns) >= LANDSCAPE_COLUMNS
        column_widths(table, Inches(11.69 - 2.5) if wide else TEXT_WIDTH)
        for r_i, row in enumerate(table.rows):
            if r_i == 0:
                trpr = row._tr.get_or_add_trPr()
                hdr = OxmlElement("w:tblHeader")
                trpr.append(hdr)
            cant = OxmlElement("w:cantSplit")
            row._tr.get_or_add_trPr().append(cant)
            for cell in row.cells:
                for p in cell.paragraphs:
                    tight(p)
                    p.paragraph_format.first_line_indent = Inches(0)
                    p.paragraph_format.left_indent = Inches(0)
                    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
                    for run in p.runs:
                        set_run_font(run, 12, bold=True if r_i == 0 else None)


def label_runs(paragraph, pattern):
    """Make the leading 'ตารางที่ x.y' / 'รูปที่ x.y' bold and the rest regular."""
    text = paragraph.text
    m = re.match(pattern, text)
    for r in list(paragraph.runs):
        r._element.getparent().remove(r._element)
    head = paragraph.add_run(m.group(0))
    set_run_font(head, 16, bold=True)
    tail = paragraph.add_run(text[m.end():])
    set_run_font(tail, 16, bold=False)


def next_block_is_table(paragraph):
    nxt = paragraph._element.getnext()
    return nxt is not None and nxt.tag == qn("w:tbl")


def format_body(doc):
    heading_indent = 0.0
    seen_title = 0
    for p in doc.paragraphs:
        style = p.style.name
        text = p.text.strip()
        tight(p)
        has_image = bool(p._element.findall(".//" + qn("w:drawing")))
        if style in ("Heading 1", "Title") or (style == "Heading 2" and seen_title == 1 and not re.match(r"\d", text)):
            seen_title += 1
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            for r in p.runs:
                set_run_font(r, 18, bold=True)
            continue
        if style == "Heading 2":
            heading_indent = 0.0
            p.paragraph_format.left_indent = Inches(0)
            tight(p, before=16)
            p.paragraph_format.keep_with_next = True
            for r in p.runs:
                set_run_font(r, 16, bold=True)
            continue
        if style in ("Heading 3", "Heading 4"):
            heading_indent = 0.5 if style == "Heading 3" else 1.0
            p.paragraph_format.left_indent = Inches(heading_indent)
            tight(p, before=8)
            p.paragraph_format.keep_with_next = True
            for r in p.runs:
                set_run_font(r, 16, bold=True)
            continue
        if has_image:
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.first_line_indent = Inches(0)
            p.paragraph_format.keep_with_next = True
            tight(p, before=8)
            for shape in p._element.findall(".//" + qn("wp:extent")):
                cx, cy = int(shape.get("cx")), int(shape.get("cy"))
                if cx > TEXT_WIDTH:
                    shape.set("cx", str(int(TEXT_WIDTH)))
                    shape.set("cy", str(int(cy * TEXT_WIDTH / cx)))
            for ext in p._element.findall(".//" + qn("a:ext")):
                cx, cy = int(ext.get("cx")), int(ext.get("cy"))
                if cx > TEXT_WIDTH:
                    ext.set("cx", str(int(TEXT_WIDTH)))
                    ext.set("cy", str(int(cy * TEXT_WIDTH / cx)))
            continue
        if re.match(r"รูปที่ \d+\.\d+", text):
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.first_line_indent = Inches(0)
            label_runs(p, r"รูปที่ \d+\.\d+")
            tight(p)
            p.paragraph_format.space_after = Pt(8)
            continue
        if re.match(r"ตารางที่ \d+\.\d+", text):
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT
            p.paragraph_format.first_line_indent = Inches(0)
            p.paragraph_format.keep_with_next = True
            label_runs(p, r"ตารางที่ \d+\.\d+")
            tight(p, before=8)
            continue
        if text and len(text) <= 40 and next_block_is_table(p):
            # sub-labels such as "ลำดับเหตุการณ์หลัก" that introduce a table
            p.paragraph_format.left_indent = Inches(heading_indent)
            p.paragraph_format.keep_with_next = True
            tight(p, before=8)
            for r in p.runs:
                set_run_font(r, 16, bold=True)
            continue
        if style == "Date" or (text and seen_title >= 1 and re.match(r"^\d+ \S+ \d{4}$", text)):
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            for r in p.runs:
                set_run_font(r, 16)
            continue
        if not text:
            continue
        thai_distribute(p)
        p.paragraph_format.first_line_indent = Inches(heading_indent + 0.5)
        p.paragraph_format.left_indent = Inches(0)
        if p.paragraph_format.keep_with_next is None and next_block_is_table(p):
            p.paragraph_format.keep_with_next = True
        for r in p.runs:
            set_run_font(r, 16)
    # A blank line after each table, as in the manual's examples.
    for table in doc.tables:
        nxt = table._element.getnext()
        spacer = OxmlElement("w:p")
        table._element.addnext(spacer)


def render_pdf():
    subprocess.run(["soffice", "--headless", "--convert-to", "pdf", "--outdir", str(DOCS), str(OUT)],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    pdf = OUT.with_suffix(".pdf")
    text = subprocess.run(["pdftotext", "-layout", str(pdf), "-"], check=True,
                          capture_output=True, text=True).stdout
    return [re.sub(r"\s+", "", page) for page in text.split("\f")]


def squash(text):
    return re.sub(r"\s+", "", text)


def row_key(tr):
    cells = tr.findall(qn("w:tc"))
    texts = ["".join(t.text or "" for t in c.iter(qn("w:t"))) for c in cells]
    key = squash(texts[0])[:12] if texts else ""
    if len(key) < 4 and len(texts) > 1:
        key += squash(texts[1])[:8]
    return key


def captioned_tables(doc):
    out = []
    for tbl in doc.element.body.iter(qn("w:tbl")):
        cap = tbl.getprevious()
        if cap is None or cap.tag != qn("w:p"):
            continue
        text = "".join(t.text or "" for t in cap.iter(qn("w:t")))
        if re.match(r"ตารางที่ \d+\.\d+", text):
            out.append((cap, tbl, text))
    return out


def split_one_spanning_table(doc, pages, done):
    """Split the first captioned table that crosses a page; return True if one was split."""
    import copy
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
        split_at = None
        for i, tr in enumerate(rows[1:], start=1):
            key = row_key(tr)
            if key and key not in pages[page]:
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
        head_text = re.match(r"ตารางที่ \d+\.\d+", base).group(0)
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
        pbb = OxmlElement("w:pageBreakBefore")
        ppr.insert(0, pbb)
        tbl.addnext(new_cap)
        new_cap.addnext(rest)
        return True
    return False


def add_continued_captions(doc, max_rounds=40):
    """Manual 3.6.5: a table that runs onto the next page repeats as 'ตารางที่ x.y ... (ต่อ)'."""
    done = set()
    for _ in range(max_rounds):
        doc.save(str(OUT))
        pages = render_pdf()
        if not split_one_spanning_table(doc, pages, done):
            return
        print("  split a table across pages")


def main():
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
    add_continued_captions(doc)
    doc.save(str(OUT))
    render_pdf()
    print("wrote", OUT, "and", OUT.with_suffix(".pdf"))


if __name__ == "__main__":
    main()
