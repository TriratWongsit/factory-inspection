"""Render both pages at identical DPI; compare artwork separately from live data."""
import argparse
import json
import subprocess
import tempfile
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw

parser = argparse.ArgumentParser()
parser.add_argument("pdf", type=Path)
parser.add_argument("--reference", type=Path, default=Path("docs/reference/robot-layout-reference.pdf"))
parser.add_argument("--out-dir", type=Path, default=Path("output/pdf"))
parser.add_argument("--report", type=Path, default=Path("docs/reference-visual-comparison.json"))
args = parser.parse_args()
layout = json.loads(Path("src/data/pdf-form-layout.json").read_text())
args.out_dir.mkdir(parents=True, exist_ok=True)
reports = []
with tempfile.TemporaryDirectory(prefix="robot-pdf-compare-") as tmp:
    for label, path in [("reference", args.reference), ("updated", args.pdf)]:
        subprocess.run(["pdftoppm", "-r", "144", "-png", str(path), str(Path(tmp, label))], check=True)
    for page in (1, 2):
        ref = Image.open(Path(tmp, f"reference-{page}.png")).convert("RGB")
        updated = Image.open(Path(tmp, f"updated-{page}.png")).convert("RGB")
        assert ref.size == updated.size == (2016, 1224)
        delta = ImageChops.difference(ref, updated)
        masked = delta.copy()
        p = layout["pages"][page-1]
        header_row = 5 if page == 1 else 32
        top = p["rowEdges"][header_row-p["firstRow"]]
        bottom = p["rowEdges"][header_row-p["firstRow"]+1]
        month = (round((layout["columnEdges"][6]+.7)*2), round((top+.4)*2),
                 round((layout["columnEdges"][-1]-.7)*2), round((bottom-.4)*2))
        # This mask contains only month/year. Results and signatures are not
        # hidden by this comparison; use the blank export for artwork QA.
        ImageDraw.Draw(masked).rectangle(month, fill="black")
        changed = sum(1 for pixel in masked.get_flattened_data() if max(pixel) > 0)
        side = Image.new("RGB", (ref.width*2, ref.height+42), "#eeeeee")
        side.paste(ref, (0, 42))
        side.paste(updated, (ref.width, 42))
        draw = ImageDraw.Draw(side)
        draw.text((16, 12), f"PAGE {page} - REFERENCE", fill="black")
        draw.text((ref.width+16, 12), "UPDATED EXPORT - month/year is live data", fill="black")
        side.save(args.out_dir / f"comparison-page-{page}.png")
        Image.blend(ref, updated, .5).save(args.out_dir / f"overlay-page-{page}.png")
        updated.save(args.out_dir / f"updated-page-{page}.png")
        reports.append({"page": page, "dpi": 144, "pixelDimensions": list(ref.size),
                        "differenceBoundingBoxPx": delta.getbbox(),
                        "intentionalDataDifference": "month/year instead of dotted blank",
                        "maskedMonthBoxPx": month, "changedPixelsOutsideMonth": changed,
                        "differenceOutsideMonthBoundingBoxPx": masked.getbbox()})
args.report.write_text(json.dumps(reports, indent=2)+"\n")
print(json.dumps(reports, indent=2))
