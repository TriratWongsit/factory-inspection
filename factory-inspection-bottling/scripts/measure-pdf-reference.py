"""Measure the user-approved PDF in points, with all coordinates from top-left.

Static artwork is retained as PDF vectors/text, not recreated from a bitmap.
Black grid rules in this Microsoft Print To PDF file are filled rectangles;
their centre lines, rather than the outside of their ink, define cell edges.
"""
import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path
import pdfplumber

parser = argparse.ArgumentParser()
parser.add_argument("reference", type=Path)
parser.add_argument("--out", type=Path, default=Path("docs/pdf-reference-measurements.json"))
args = parser.parse_args()
source = json.loads(Path("docs/pdf-typography-source.json").read_text())

def rounded(value):
    return round(value, 6)

with pdfplumber.open(args.reference) as pdf:
    assert len(pdf.pages) == 2
    pages = []
    for index, page in enumerate(pdf.pages):
        assert list(page.mediabox) == [0, 0, 1008, 612]
        assert list(page.cropbox) == [0, 0, 1008, 612]
        black = [r for r in page.rects if r["non_stroking_color"] == (0, 0, 0)]
        vertical = sorted({rounded(r["x0"] + r["width"] / 2)
                           for r in black if abs(r["width"] - .72) < .01 and r["height"] > 25})
        horizontal = sorted({rounded(r["top"] + r["height"] / 2)
                             for r in black if abs(r["height"] - .72) < .01 and r["width"] > 450})
        # Header/day/category boundaries are measured independently per page.
        assert len(vertical) == 38
        assert abs(vertical[6] - 467.4) < .01
        assert all(abs(vertical[i + 1] - vertical[i] - 16.44) < .01 for i in range(6, 37))
        table_top = horizontal[0]
        assert abs(table_top - 107.64) < .01
        # Source rows map 1:1 onto the original Excel rows. Borderless heading
        # and footnote rows use measured text extents; data rows use rule centres.
        if index == 0:
            table_rows = [107.64, 123, 138.36, 150.12, 175.68, 201.24,
                          226.8, 252.36, 277.92, 303.48, 329.04, 340.8,
                          366.36, 391.92, 417.48, 443.04, 460.68, 478.32,
                          492.12, 507.72, 523.32, 538.92]
            first_row, last_row, roles = 1, 27, [20, 21, 22]
            foot = [552, 570]
        else:
            table_rows = [107.64, 123, 138.36, 150.12, 185.88, 221.64,
                          257.4, 270.12, 306.12, 342.12, 355.92, 369.72,
                          383.52, 395.28, 407.04, 418.8, 430.56, 442.32,
                          454.08, 465.84]
            first_row, last_row, roles = 28, 52, [41, 42, 43]
            foot = [479, 497]
        # Every table row boundary above must be backed by an actual PDF rule.
        # Three per-page header separators are split/merged but still measured.
        for y in table_rows:
            assert min(abs(y - v) for v in horizontal) < .01, (index, y)
        row_edges = [49, 64, 78, 92] + table_rows + foot
        assert len(row_edges) == last_row - first_row + 2
        slots = {}
        for role, row in zip(["operator", "reviewer", "acknowledger"], roles):
            top, bottom = row_edges[row - first_row:row - first_row + 2]
            underscores = [c for c in page.chars if c["text"] == "_"
                           and vertical[3] < c["x0"] < vertical[4]
                           and top <= (c["top"] + c["bottom"]) / 2 <= bottom]
            assert underscores, (index, role)
            slots[role] = {"row": row, "x": rounded(min(c["x0"] for c in underscores)),
                           "y": rounded(top + 1),
                           "width": rounded(max(c["x1"] for c in underscores) - min(c["x0"] for c in underscores)),
                           "height": rounded(bottom - top - 2)}
        counts = Counter((c["fontname"], rounded(c["size"])) for c in page.chars)
        pages.append({"page": index + 1, "mediaBox": list(page.mediabox),
                      "cropBox": list(page.cropbox), "firstRow": first_row,
                      "lastRow": last_row, "columnEdges": vertical,
                      "rowEdges": row_edges, "summarySlots": slots,
                      "gridRuleCentersY": horizontal, "gridThicknessPt": .72,
                      "green": "#92D050", "fontsAndSizes": [
                          {"resource": f, "effectiveSizePt": size, "characters": count}
                          for (f, size), count in counts.most_common()]})

result = {"referenceSha256": hashlib.sha256(args.reference.read_bytes()).hexdigest(),
          "sourceHash": source["sourceHash"], "coordinateOrigin": "top-left",
          "units": "pt", "headerSizePt": 9.593625, "recordsSizePt": 8.274525,
          "scaleAppliedToRuntimeText": 1, "pages": pages}
args.out.parent.mkdir(parents=True, exist_ok=True)
args.out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
print(json.dumps({"referenceSha256": result["referenceSha256"], "pages": len(pages),
                  "columns": len(pages[0]["columnEdges"]) - 1, "output": str(args.out)}))
