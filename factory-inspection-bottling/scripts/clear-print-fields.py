"""Remove only the dynamic header text inside calibrated spreadsheet cells."""
import json
import sys

import fitz

with fitz.open(sys.argv[1]) as document:
    boxes = json.load(open(sys.argv[2], encoding="utf-8"))
    for page in document:
        regions = [
            fitz.Rect(b["x"], page.rect.height - b["y"] - b["height"],
                      b["x"] + b["width"], page.rect.height - b["y"])
            for b in boxes if b["page"] == page.number
        ]
        for block in page.get_text("rawdict", flags=fitz.TEXTFLAGS_TEXT)["blocks"]:
            for line in block.get("lines", []):
                for span in line["spans"]:
                    for item in span["chars"]:
                        char = fitz.Rect(item["bbox"])
                        middle = (char.tl + char.br) / 2
                        if any(middle in r for r in regions):
                            # A thin mark through the center targets only this glyph.
                            point = fitz.Rect(middle.x - 0.02, middle.y - 0.02,
                                              middle.x + 0.02, middle.y + 0.02)
                            page.add_redact_annot(point, fill=False, cross_out=False)
        if page.first_annot:
            page.apply_redactions(images=0, graphics=0, text=0)
    document.save(sys.argv[3], garbage=3, deflate=True)
