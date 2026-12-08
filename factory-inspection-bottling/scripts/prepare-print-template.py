# Derivative print configuration only: preserve all source cells, styles, merges and dimensions.
import zipfile,xml.etree.ElementTree as E
from pathlib import Path
src=Path('docs/MA-07 Robot ป้อนกล่อง.xlsx'); out=Path('docs/robot-print-template.xlsx')
ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'; E.register_namespace('',ns); E.register_namespace('r','http://schemas.openxmlformats.org/officeDocument/2006/relationships')
with zipfile.ZipFile(src) as z,zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as target:
 for name in z.namelist():
  data=z.read(name)
  if name=='xl/workbook.xml':
   root=E.fromstring(data);d=E.SubElement(root,'{%s}definedNames'%ns)
   E.SubElement(d,'{%s}definedName'%ns,{'name':'_xlnm.Print_Area','localSheetId':'3'}).text="'Robot ป้อนกล่อง'!$A$1:$AK$52"
   data=E.tostring(root,encoding='utf-8',xml_declaration=True)
  if name=='xl/worksheets/sheet4.xml':
   root=E.fromstring(data);sp=root.find('{%s}sheetPr'%ns)
   if sp is None:sp=E.Element('{%s}sheetPr'%ns);root.insert(0,sp)
   for el in list(sp):
    if el.tag=='{%s}pageSetUpPr'%ns:sp.remove(el)
   E.SubElement(sp,'{%s}pageSetUpPr'%ns,{'fitToPage':'1','autoPageBreaks':'0'})
   setup=root.find('{%s}pageSetup'%ns);setup.set('fitToWidth','1');setup.set('fitToHeight','0');setup.set('scale','100')
   for tag in ['rowBreaks','colBreaks']:
    el=root.find('{%s}%s'%(ns,tag))
    if el is not None:root.remove(el)
   breaks=E.SubElement(root,'{%s}rowBreaks'%ns,{'count':'1','manualBreakCount':'1'})
   E.SubElement(breaks,'{%s}brk'%ns,{'id':'27','min':'0','max':'16383','man':'1'})
   data=E.tostring(root,encoding='utf-8',xml_declaration=True)
  target.writestr(name,data)
print(out)
