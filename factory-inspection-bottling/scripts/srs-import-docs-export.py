"""Turn a Claude Docs export of the SRS into docs/SRS-FactoryCheck.md + docs/srs-figures/*.png.

Usage: python3 scripts/srs-import-docs-export.py <markdown-export.json> <pdf-export.json>
Each argument is the saved result of the Docs `export` tool (format markdown / pdf).
Figures are taken from the PDF export in page order and matched, in order, to the
"รูปที่ N.M" captions in the Markdown.
"""
import base64
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
FIGS = DOCS / "srs-figures"


def load(path):
    return base64.b64decode(json.load(open(path))["data"]["bytes_b64"])


def main(md_json, pdf_json):
    lines = load(md_json).decode("utf-8").split("\n")
    with tempfile.TemporaryDirectory() as tmp:
        pdf = Path(tmp) / "export.pdf"
        pdf.write_bytes(load(pdf_json))
        subprocess.run(["pdfimages", "-png", str(pdf), str(Path(tmp) / "fig")], check=True)
        images = sorted(Path(tmp).glob("fig-*.png"))
        out, skip, captions = [], False, []
        for line in lines:
            if line.startswith(("*Diagram:", "*Image:")):  # figure placeholder: drop it and its fallback text
                skip = True
                continue
            m = re.match(r"รูปที่ (\d+)\.(\d+) ", line)
            if skip and not m:
                continue
            skip = False
            if line.endswith("\\"):
                continue
            if m:
                while out and out[-1].strip():
                    out.pop()
                name = f"fig-{m.group(1)}-{m.group(2)}.png"
                captions.append(name)
                out.append(f"![รูปที่ {m.group(1)}.{m.group(2)}](srs-figures/{name})")
                out.append("")
            out.append(line)
        if len(images) != len(captions):
            sys.exit(f"{len(images)} images in the PDF but {len(captions)} figure captions in the Markdown")
        FIGS.mkdir(exist_ok=True)
        for old in FIGS.glob("*.png"):
            old.unlink()
        for img, name in zip(images, captions):
            (FIGS / name).write_bytes(img.read_bytes())
    text = "\n".join(out).replace(" · @Nick", "")
    (DOCS / "SRS-FactoryCheck.md").write_text(text, encoding="utf-8")
    print(f"wrote docs/SRS-FactoryCheck.md and {len(captions)} figures")


if __name__ == "__main__":
    main(*sys.argv[1:3])
