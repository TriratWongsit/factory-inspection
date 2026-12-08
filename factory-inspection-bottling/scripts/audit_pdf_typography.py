"""Audit reference geometry, actual PDF font sizes, and retained content streams."""
import argparse
import hashlib
import json
import re
from collections import Counter
from pathlib import Path
import pdfplumber
from pdfminer.pdftypes import resolve1

parser = argparse.ArgumentParser()
parser.add_argument('pdf', type=Path)
parser.add_argument('--out', required=True, type=Path)
parser.add_argument('--template', type=Path)
args = parser.parse_args()
profile = json.loads(Path('src/data/pdf-print-profile.json').read_text())
layout = json.loads(Path('src/data/pdf-form-layout.json').read_text())
validation = json.loads(Path('docs/angsana-layout-validation.json').read_text())
measured = json.loads(Path('docs/pdf-reference-measurements.json').read_text())
reference_path = Path('docs/reference/robot-layout-reference.pdf')
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()

def streams(page):
    contents = resolve1(page.page_obj.attrs.get('Contents', []))
    return [resolve1(s).get_data() for s in (contents if isinstance(contents, list) else [contents])]

def rules(page):
    return [r for r in page.rects if r['non_stroking_color'] == (0, 0, 0)
            and (abs(r['width'] - .72) < .01 or abs(r['height'] - .72) < .01)]

def cell(page_index, row, col, col_span=1, row_span=1):
    p = layout['pages'][page_index]
    return (layout['columnEdges'][col-1], p['rowEdges'][row-p['firstRow']],
            layout['columnEdges'][col-1+col_span], p['rowEdges'][row-p['firstRow']+row_span])

def chars_in(page, box):
    left, top, right, bottom = box
    return [c for c in page.chars if c['text'].strip() and
            left+.5 <= (c['x0']+c['x1'])/2 <= right-.5 and
            top+.3 <= (c['top']+c['bottom'])/2 <= bottom-.3]

def line_count(chars):
    # Reference Thai marks sometimes have separate, zero-advance text objects.
    # Group those with the base line, rather than counting marks as extra lines.
    tops=[]
    for c in sorted(chars, key=lambda c:c['top']):
        if not any(abs(c['top']-t)<2.5 for t in tops): tops.append(c['top'])
    return len(tops)

base = args.template or args.pdf
base_hash_ok = sha(base) == validation['pdfSha256'] == profile['templateSha256']
pages = []
with pdfplumber.open(reference_path) as reference, pdfplumber.open(base) as template, pdfplumber.open(args.pdf) as document:
    stream_match = len(document.pages) == len(reference.pages) == len(template.pages) == 2
    for pi, page in enumerate(document.pages):
        ref = reference.pages[pi]
        stream_match = stream_match and all(s in streams(template.pages[pi]) for s in streams(ref)) and all(s in streams(page) for s in streams(template.pages[pi]))
        coords = ['x0','top','width','height']
        output_rules=rules(page)
        deltas=[min(max(abs(r[k]-o[k]) for k in coords) for o in output_rules) for r in rules(ref)]
        record_rows=[8,9,10,11,12,13,14,16,17,18,19] if pi==0 else [35,36,37,39,40]
        records=[c for row in record_rows for col in [2,3,4] for c in chars_in(page,cell(pi,row,col))]
        reference_records=[c for row in record_rows for col in [2,3,4] for c in chars_in(ref,cell(pi,row,col))]
        headers=[c for c in page.chars if c['text'].strip() and c['top']<107 and c['x1']<930]
        line_checks={}
        selected=[('B10',10,2),('D19',19,4)] if pi==0 else [('C40',40,3)]
        for address,row,col in selected:
            line_checks[address]={'reference':line_count(chars_in(ref,cell(pi,row,col))),
                                  'output':line_count(chars_in(page,cell(pi,row,col)))}
        fonts=resolve1(page.page_obj.resources['Font'])
        programs=[]
        for resource, font in fonts.items():
            root=resolve1(font)
            child=resolve1(resolve1(root['DescendantFonts'])[0]) if 'DescendantFonts' in root else root
            descriptor=resolve1(child.get('FontDescriptor',{}))
            program=descriptor.get('FontFile2') or descriptor.get('FontFile3')
            digest=hashlib.sha256(resolve1(program).get_data()).hexdigest() if program else None
            approved={f['sha256'] for f in profile['referenceFontPrograms']} | set(profile['fontProgramSha256'].values())
            programs.append({'resource':str(resource),'name':str(root.get('BaseFont')),'embedded':bool(program),'approved':digest in approved})
        day_widths=[layout['columnEdges'][i+1]-layout['columnEdges'][i] for i in range(6,37)]
        month_row=5 if pi==0 else 32
        time_box=cell(pi,month_row,6,1,2)
        month_box=cell(pi,month_row,7,31)
        text=page.extract_text() or ''
        pages.append({
            'page':pi+1,'mediaBox':list(page.mediabox),'cropBox':list(page.cropbox),
            'F14Landscape':list(page.mediabox)==list(page.cropbox)==[0,0,1008,612],
            'gridRuleCountReference':len(deltas),'maxGridRuleDeltaPt':max(deltas),
            'greenFillsMatch':all(any(max(abs(r[k]-o[k]) for k in coords)<.001 and o['non_stroking_color']==r['non_stroking_color'] for o in page.rects) for r in ref.rects if r['non_stroking_color']==(146/255,208/255,80/255)),
            'headerSizesPt':sorted({round(c['size'],6) for c in headers}),
            'recordSizesPt':sorted({round(c['size'],6) for c in records}),
            'headerMatchesReference':bool(headers) and all(abs(c['size']-profile['headerSizePt'])<.001 for c in headers),
            'recordsMatchReference':bool(records) and Counter(round(c['size'],5) for c in records)==Counter(round(c['size'],5) for c in reference_records),
            'primaryRecordSizePt':Counter(round(c['size'],5) for c in records).most_common(1)[0][0],
            'embeddedPrograms':programs,'allFontsEmbeddedAndApproved':all(p['embedded'] and p['approved'] for p in programs),
            'lineCounts':line_checks,'selectedLineCountsMatch':all(v['reference']==v['output']==2 for v in line_checks.values()),
            'timeHeaderExactlyTwoLines':line_count(chars_in(page,time_box))==2,
            'monthHeaderSingleLine':line_count(chars_in(page,month_box))==1,
            'dateColumns':len(day_widths),'dayWidthsPt':[min(day_widths),max(day_widths)],
            'dateWidthsMatch':len(day_widths)==31 and all(abs(w-16.44)<.0001 for w in day_widths),
            'extraFooterFound':bool(re.search(r'BLANK TEMPLATE|Symbol / X;|small number = actual minutes|Full signatures, status and defects',text)),
            'nonBlank':len(page.chars)>200,
        })
passed=base_hash_ok and stream_match and sha(reference_path)==measured['referenceSha256']==profile['referenceSha256'] and all(
    p['F14Landscape'] and p['maxGridRuleDeltaPt']<=1 and p['greenFillsMatch'] and p['headerMatchesReference'] and p['recordsMatchReference'] and p['allFontsEmbeddedAndApproved'] and p['selectedLineCountsMatch'] and p['timeHeaderExactlyTwoLines'] and p['monthHeaderSingleLine'] and p['dateWidthsMatch'] and not p['extraFooterFound'] and p['nonBlank'] for p in pages)
result={'file':str(args.pdf),'sha256':sha(args.pdf),'referenceSha256':sha(reference_path),'pages':pages,
        'templateLayoutContentVerified':base_hash_ok and stream_match,'automatedSamplePass':passed,
        'physicalPrintTested':False,'note':'Static reference streams preserved. Coordinates are rule centres in pt from top-left; dynamic text sizes are effective PDF points, with no second print scaling.'}
args.out.parent.mkdir(parents=True,exist_ok=True)
args.out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'automatedSamplePass':passed,'templateLayoutContentVerified':stream_match,'report':str(args.out)}))
