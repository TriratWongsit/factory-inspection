"""Compare every staged form at 144 DPI with its source pages and signed output."""
import json
import sys
from pathlib import Path
from zipfile import ZipFile

import fitz

root = Path(sys.argv[1])
reference = Path("source-forms/print-2568")
registry = json.loads((root / "registry.json").read_text())
report = {}
for row in registry:
    for key in row["packages"]:
        folder = root / key
        candidate = json.loads((folder / "candidate.json").read_text())
        original = fitz.open(reference / row["sourceHash"] / row["reference"])
        base = fitz.open(folder / "qa-original.pdf")
        signed = fitz.open(folder / "qa-signed.pdf")
        with ZipFile(folder / "package.zip") as package:
            geometry = json.loads(package.read("manifest.json"))["cells"]
        problems = []
        if len(original) != len(base) or len(base) != len(signed):
            problems.append("source page count differs")
        for index, (raw, blank, filled) in enumerate(zip(original, base, signed)):
            raw_image, blank_image, filled_image = [
                p.get_pixmap(matrix=fitz.Matrix(2, 2), colorspace=fitz.csGRAY)
                for p in (raw, blank, filled)
            ]
            if raw_image.irect != blank_image.irect or blank_image.irect != filled_image.irect:
                problems.append(f"page {index+1} dimensions differ")
                continue
            permitted = fitz.Pixmap(fitz.csGRAY, blank_image.irect, 0)
            permitted.clear_with()
            for cell in geometry.values():
                if cell["page"] != index:
                    continue
                area = fitz.Rect(cell["x"], blank.rect.height - cell["y"] - cell["height"],
                                 cell["x"] + cell["width"], blank.rect.height - cell["y"])
                area = (area * 2).irect + (-2, -2, 2, 2)
                permitted.set_rect(area & permitted.irect, (255,))
            mask, before, after = permitted.samples, blank_image.samples, filled_image.samples
            additions = sum(a != b and m == 255 for a, b, m in zip(before, after, mask))
            outside = sum(a != b and m != 255 for a, b, m in zip(before, after, mask))
            if outside:
                problems.append(f"page {index+1} has {outside} changed pixels outside calibrated cells")
            if not additions:
                problems.append(f"page {index+1} did not receive sample data")
            source_delta = sum(a != b for a, b in zip(raw_image.samples, before)) / len(before)
            if source_delta > 0.012:
                problems.append(f"page {index+1} background pixels differ {source_delta:.1%} from source")
        if candidate["unmappedImages"]:
            problems.append(f'{candidate["unmappedImages"]} unmatched images')
        report[key] = {"issues": problems, "pages": len(base)}
        print(key, "PASS" if not problems else "HOLD", row["sheet"], *problems)
(root / "visual-results.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
