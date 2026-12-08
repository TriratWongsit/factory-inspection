/*
 * Export original OP/MT worksheets through LibreOffice Calc.
 * Run against a private localhost LibreOffice instance with an isolated profile.
 */
import com.sun.star.beans.PropertyValue;
import com.sun.star.beans.XPropertySet;
import com.sun.star.awt.Point;
import com.sun.star.awt.Size;
import com.sun.star.drawing.XDrawPageSupplier;
import com.sun.star.drawing.XShape;
import com.sun.star.graphic.XGraphicProvider;
import com.sun.star.lang.XMultiServiceFactory;
import com.sun.star.text.XText;
import com.sun.star.bridge.XUnoUrlResolver;
import com.sun.star.container.XNameAccess;
import com.sun.star.container.XNameContainer;
import com.sun.star.style.XStyleFamiliesSupplier;
import com.sun.star.table.XCell;
import com.sun.star.sheet.XSheetCellCursor;
import com.sun.star.sheet.XSheetCellRange;
import com.sun.star.drawing.FillStyle;
import com.sun.star.drawing.LineStyle;
import com.sun.star.frame.XComponentLoader;
import com.sun.star.frame.XModel;
import com.sun.star.frame.XStorable;
import com.sun.star.sheet.XSpreadsheet;
import com.sun.star.sheet.XSheetPageBreak;
import com.sun.star.sheet.XSpreadsheetDocument;
import com.sun.star.sheet.XSpreadsheetView;
import com.sun.star.uno.UnoRuntime;
import com.sun.star.uno.XComponentContext;
import com.sun.star.util.XCloseable;
import com.sun.star.comp.helper.Bootstrap;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Base64;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

public final class PrintSourceWorkbook {
    private static final Pattern FORM_SHEET =
        Pattern.compile("^(?:op|mt)(?:_|\\s|-)|ช่าง|\\bop รายวัน", Pattern.CASE_INSENSITIVE);

    private static <T> T as(Class<T> type, Object value) {
        return UnoRuntime.queryInterface(type, value);
    }

    private static PropertyValue prop(String name, Object value) {
        PropertyValue result = new PropertyValue();
        result.Name = name;
        result.Value = value;
        return result;
    }

    private static void fitCalendarHeaders(XSpreadsheet sheet) throws Exception {
        for (int row = 0; row < 100; row++) {
            for (int first = 4; first < 14; first++) {
                int day = 1;
                while (day <= 31) {
                    XCell cell = sheet.getCellByPosition(first + day - 1, row);
                    String displayed = as(XText.class, cell).getString();
                    if (cell.getValue() != day && !displayed.strip().equals(Integer.toString(day)))
                        break;
                    day++;
                }
                if (day != 32) continue;
                for (int index = 0; index < 31; index++) {
                    XCell cell = sheet.getCellByPosition(first + index, row);
                    // A number that cannot fit in Calc prints as ###. The
                    // calendar header is a label, so preserve it as text.
                    as(XText.class, cell).setString(Integer.toString(index + 1));
                    XPropertySet format = as(XPropertySet.class, cell);
                    format.setPropertyValue("IsTextWrapped", false);
                    format.setPropertyValue("ShrinkToFit", true);
                    format.setPropertyValue("HoriJustify", com.sun.star.table.CellHoriJustify.CENTER);
                }
                break;
            }
        }
    }

    private static void fillWorksheet(XComponentContext remote, Object document,
                                      Object selected, Path operations) throws Exception {
        XSpreadsheet sheet = as(XSpreadsheet.class, selected);
        var drawPage = as(XDrawPageSupplier.class, selected).getDrawPage();
        XMultiServiceFactory factory = as(XMultiServiceFactory.class, document);
        XGraphicProvider graphics = as(XGraphicProvider.class, remote.getServiceManager()
            .createInstanceWithContext("com.sun.star.graphic.GraphicProvider", remote));
        for (String line : Files.readAllLines(operations, StandardCharsets.UTF_8)) {
            if (line.isBlank()) continue;
            String[] values = line.split("\t", -1);
            if (values.length < 3 || !values[1].matches("[A-Z]{1,3}[1-9][0-9]{0,3}"))
                throw new IllegalArgumentException("Invalid worksheet operation");
            if (values[0].equals("probe")) continue;
            Object cell = sheet.getCellRangeByName(values[1]);
            if (values[0].equals("text")) {
                String value = new String(Base64.getDecoder().decode(values[2]), StandardCharsets.UTF_8);
                if (value.equals("/") || value.equals("X")) {
                    as(XText.class, cell).setString("");
                    XPropertySet gridCell = as(XPropertySet.class, cell);
                    Point position = (Point) gridCell.getPropertyValue("Position");
                    Size box = (Size) gridCell.getPropertyValue("Size");
                    // Use the cell as the bounding box so imported BIFF text runs
                    // cannot override the printed mark's alignment or color.
                    Object mark = factory.createInstance("com.sun.star.drawing.TextShape");
                    XShape markShape = as(XShape.class, mark);
                    drawPage.add(markShape);
                    XPropertySet format = as(XPropertySet.class, mark);
                    format.setPropertyValue("TextAutoGrowHeight", false);
                    format.setPropertyValue("TextAutoGrowWidth", false);
                    format.setPropertyValue("TextLeftDistance", 0);
                    format.setPropertyValue("TextRightDistance", 0);
                    format.setPropertyValue("TextUpperDistance", 0);
                    format.setPropertyValue("TextLowerDistance", 0);
                    format.setPropertyValue("TextVerticalAdjust", com.sun.star.drawing.TextVerticalAdjust.CENTER);
                    as(XText.class, mark).setString(value);
                    var cursor = as(XText.class, mark).createTextCursor();
                    cursor.gotoStart(false);
                    cursor.gotoEnd(true);
                    XPropertySet ink = as(XPropertySet.class, cursor);
                    ink.setPropertyValue("ParaAdjust", com.sun.star.style.ParagraphAdjust.CENTER);
                    ink.setPropertyValue("CharFontName", "Angsana New");
                    ink.setPropertyValue("CharWeight", com.sun.star.awt.FontWeight.BOLD);
                    ink.setPropertyValue("CharColor", 0);
                    ink.setPropertyValue("CharHeight", (float) Math.min(16, Math.min(box.Width, box.Height) * 72 / 2540.0 * 0.9));
                    markShape.setPosition(position);
                    markShape.setSize(box);
                } else if (value.isEmpty()) {
                    as(XCell.class, cell).setFormula("");
                } else {
                    as(XText.class, cell).setString(value);
                }
            } else if (values[0].equals("image") && values.length == 6) {
                int pixelWidth = Integer.parseInt(values[3]), pixelHeight = Integer.parseInt(values[4]);
                XPropertySet properties = as(XPropertySet.class, cell);
                Point position = (Point) properties.getPropertyValue("Position");
                Size box = (Size) properties.getPropertyValue("Size");
                if (values[5].equals("summary")) {
                    position.X += (int) (box.Width * .62);
                    box.Width = (int) (box.Width * .38);
                }
                Object drawing = factory.createInstance("com.sun.star.drawing.GraphicObjectShape");
                XShape shape = as(XShape.class, drawing);
                drawPage.add(shape);
                Path image = operations.getParent().resolve(values[2]).normalize();
                if (!image.getParent().equals(operations.getParent()) || !values[2].matches("[0-9]+\\.png"))
                    throw new IllegalArgumentException("Invalid image path");
                var graphic = graphics.queryGraphic(new PropertyValue[] {prop("URL", image.toUri().toASCIIString())});
                if (graphic == null) throw new IllegalArgumentException("Invalid signature PNG");
                as(XPropertySet.class, drawing).setPropertyValue("Graphic", graphic);
                double scale = Math.min((box.Width - 60.0) / pixelWidth, (box.Height - 40.0) / pixelHeight);
                if (!(scale > 0)) throw new IllegalArgumentException("Signature slot too small");
                int width = Math.max(1, (int) (pixelWidth * scale)), height = Math.max(1, (int) (pixelHeight * scale));
                shape.setPosition(new Point(position.X + (box.Width - width) / 2, position.Y + (box.Height - height) / 2));
                shape.setSize(new Size(width, height));
            } else {
                throw new IllegalArgumentException("Unsupported worksheet operation");
            }
        }
    }


    private static void addProbes(Object document, Object selected, Path instructions) throws Exception {
        var sheet = as(XSpreadsheet.class, selected);
        var drawPage = as(XDrawPageSupplier.class, selected).getDrawPage();
        var factory = as(XMultiServiceFactory.class, document);
        for (String line : Files.readAllLines(instructions, StandardCharsets.UTF_8)) {
            if (!line.startsWith("probe\t")) continue;
            String[] fields = line.split("\t", -1);
            int index = Integer.parseInt(fields[2]);
            if (index < 1 || index > 65000) throw new IllegalArgumentException("Invalid probe index");
            var range = as(XSheetCellRange.class, sheet.getCellRangeByName(fields[1]));
            XSheetCellCursor cursor = sheet.createCursorByRange(range);
            cursor.collapseToMergedArea();
            XPropertySet grid = as(XPropertySet.class, cursor);
            Point point = (Point) grid.getPropertyValue("Position");
            Size size = (Size) grid.getPropertyValue("Size");
            if (size.Width <= 4 || size.Height <= 4) throw new IllegalArgumentException("Hidden probe cell " + fields[1]);
            Object object = factory.createInstance("com.sun.star.drawing.RectangleShape");
            XShape shape = as(XShape.class, object);
            drawPage.add(shape);
            var props = as(XPropertySet.class, object);
            props.setPropertyValue("FillStyle", FillStyle.SOLID);
            props.setPropertyValue("LineStyle", LineStyle.NONE);
            props.setPropertyValue("FillColor", 0x110000 + index);
            shape.setPosition(new Point(point.X + 2, point.Y + 2));
            shape.setSize(new Size(size.Width - 4, size.Height - 4));
        }
    }

    public static void main(String[] args) throws Exception {
        if (args.length != 3 && args.length != 5 && args.length != 6) {
            throw new IllegalArgumentException("Usage: PrintSourceWorkbook <port> <workbook> <output-directory> [sheet operations.tsv]");
        }
        int port = Integer.parseInt(args[0]);
        Path destination = Files.createDirectories(Path.of(args[2]).toAbsolutePath());
        XComponentContext local = Bootstrap.createInitialComponentContext(null);
        XUnoUrlResolver resolver = as(XUnoUrlResolver.class, local.getServiceManager()
            .createInstanceWithContext("com.sun.star.bridge.UnoUrlResolver", local));
        XComponentContext remote = as(XComponentContext.class, resolver.resolve(
            "uno:socket,host=127.0.0.1,port=" + port + ";urp;StarOffice.ComponentContext"));
        XComponentLoader loader = as(XComponentLoader.class, remote.getServiceManager()
            .createInstanceWithContext("com.sun.star.frame.Desktop", remote));
        String workbook = Path.of(args[1]).toAbsolutePath().toUri().toASCIIString();
        PropertyValue[] openOptions = {prop("Hidden", true), prop("ReadOnly", true),
            prop("MacroExecutionMode", (short) 0), prop("UpdateDocMode", (short) 0)};
        Object original = loader.loadComponentFromURL(workbook, "_blank", 0, openOptions);
        if (original == null) throw new IllegalStateException("Cannot open workbook");
        Map<Integer, String> forms = new LinkedHashMap<>();
        try {
            XNameAccess sheets = as(XNameAccess.class, as(XSpreadsheetDocument.class, original).getSheets());
            String[] names = sheets.getElementNames();
            for (int index = 0; index < names.length; index++) {
                String name = names[index];
                boolean visible = (Boolean) as(XPropertySet.class, sheets.getByName(name)).getPropertyValue("IsVisible");
                if (visible && FORM_SHEET.matcher(name).find() && (args.length == 3 || name.equals(args[3]))) forms.put(index, name);
            }
        } finally {
            as(XCloseable.class, original).close(true);
        }
        if (forms.isEmpty()) throw new IllegalArgumentException("No selected worksheet");
        for (var entry : forms.entrySet()) {
            String name = entry.getValue();
            Object document = loader.loadComponentFromURL(workbook, "_blank", 0, openOptions);
            try {
                XNameContainer sheets = as(XNameContainer.class, as(XSpreadsheetDocument.class, document).getSheets());
                Object selected = sheets.getByName(name);
                XSpreadsheetView view = as(XSpreadsheetView.class, as(XModel.class, document).getCurrentController());
                view.setActiveSheet(as(XSpreadsheet.class, selected));
                fitCalendarHeaders(as(XSpreadsheet.class, selected));
                // Selection export in Calc requires a cell selection, which clips floating
                // drawings. Keep the original sheet and its page setup in a temporary copy.
                for (String other : sheets.getElementNames())
                    if (!other.equals(name)) sheets.removeByName(other);
                if (args.length >= 5)
                    fillWorksheet(remote, document, selected, Path.of(args[4]));
                XNameAccess families = as(XStyleFamiliesSupplier.class, document).getStyleFamilies();
                XNameAccess styles = as(XNameAccess.class, families.getByName("PageStyles"));
                String styleName = (String) as(XPropertySet.class, selected).getPropertyValue("PageStyle");
                XPropertySet pageStyle = as(XPropertySet.class, styles.getByName(styleName));
                if (args.length == 6 && args[5].equals("f14")) {
                    pageStyle.setPropertyValue("IsLandscape", true);
                    pageStyle.setPropertyValue("Width", 35560);
                    pageStyle.setPropertyValue("Height", 21590);
                }
                pageStyle.setPropertyValue("ScaleToPagesX", (short) 1);
                pageStyle.setPropertyValue("ScaleToPagesY", (short) 0);
                XSpreadsheet worksheet = as(XSpreadsheet.class, selected);
                // A short checklist must not send just the defect table/footer
                // to a separate page. Explicit breaks through the body are kept.
                int footer = -1;
                for (int row = 5; row < 50; row++) {
                    String label = as(XText.class, worksheet.getCellByPosition(0, row)).getString();
                    if (label.startsWith("รายการความผิดปกติ")) { footer = row; break; }
                }
                final int footerRow = footer;
                if (footerRow >= 0 && as(XSheetPageBreak.class, selected).getRowPageBreaks() != null) {
                    var bodyBreak = java.util.Arrays.stream(as(XSheetPageBreak.class, selected).getRowPageBreaks())
                        .anyMatch(b -> b.ManualBreak && b.Position > 0 && b.Position <= footerRow);
                    if (!bodyBreak) pageStyle.setPropertyValue("ScaleToPagesY", (short) 1);
                }
                if (args.length == 6 && args[5].equals("package")) {
                    as(XStorable.class, document).storeToURL(destination.resolve("form.xlsx").toUri().toASCIIString(),
                        new PropertyValue[] {prop("FilterName", "Calc MS Excel 2007 XML"), prop("Overwrite", true)});
                }
                as(XStorable.class, document).storeToURL(destination.resolve(entry.getKey() + ".pdf").toUri().toASCIIString(),
                    new PropertyValue[] {prop("FilterName", "calc_pdf_Export"), prop("Overwrite", true)});
                if (args.length == 6 && args[5].equals("package")) {
                    addProbes(document, selected, Path.of(args[4]));
                    as(XStorable.class, document).storeToURL(destination.resolve("positions.pdf").toUri().toASCIIString(),
                        new PropertyValue[] {prop("FilterName", "calc_pdf_Export"), prop("Overwrite", true)});
                }
                System.out.println(entry.getKey() + "\t" + name);
            } finally {
                as(XCloseable.class, document).close(true);
            }
        }
        System.exit(0);
    }
}
