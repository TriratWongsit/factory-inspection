"""Read cell probe rectangles from a temporary calibration PDF."""
import json
import sys

import pymupdf

with pymupdf.open(sys.argv[1]) as document:
    found = {}
    for page in document:
        for render in page.get_drawings():
            color = render.get("fill")
            if color is None or len(color) != 3 or round(color[0] * 255) != 17:
                continue
            code = round(color[1] * 255) * 256 + round(color[2] * 255)
            if code == 0:
                continue
            rect = render["rect"]
            if rect.is_empty or rect.width < 1 or rect.height < 1:
                continue
            # A repeated marker must be identical on the same page. Multiple
            # pages/repeated headers require an explicit per-page mapping.
            if code in found:
                raise ValueError(f"Repeated cell probe: {code}")
            found[code] = {
                "page": page.number,
                "x": round(rect.x0, 3),
                "y": round(page.rect.height - rect.y1, 3),
                "width": round(rect.width, 3),
                "height": round(rect.height, 3),
            }
    print(json.dumps({"pages": len(document), "cells": found}))
