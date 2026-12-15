/**
 * Export Excel แบบมีรูปแบบ (ใช้ exceljs เพราะ xlsx ตัวฟรีเขียนสไตล์ไม่ได้)
 *
 * รับแถวเป็น object { หัวคอลัมน์: ค่า } แบบเดียวกับที่ส่งให้ XLSX.utils.json_to_sheet
 * แล้วจัดหน้าแบบรายงานทางการ: หัวรายงาน, หัวตารางสีเข้ม, ตรึงหัวตาราง/คอลัมน์แรก,
 * ตัวกรอง, ความกว้างคอลัมน์ตามเนื้อหา, รูปแบบตัวเลขเงิน และตั้งค่าพิมพ์ A4 แนวนอน
 */

/**
 * - text   : ข้อความสั้น ไม่ตัดบรรทัด (ค่าเริ่มต้น)
 * - long   : ข้อความยาว ความกว้างจำกัด ไม่ตัดบรรทัด (ขยายคอลัมน์เองเมื่ออยากอ่านทั้งหมด)
 * - wrap   : ข้อความหลายบรรทัด ตัดบรรทัดให้เห็นครบ
 * - money  : ตัวเลขเงิน #,##0.00
 * - number : ตัวเลขจำนวน #,##0
 * - center : ข้อความสั้นจัดกลาง (วันที่ เวลา สถานะ)
 */
export type ExcelColumnKind = "text" | "long" | "wrap" | "money" | "number" | "center";

export interface ExcelSheetSpec {
  name: string;
  title: string;
  subtitle?: string;
  rows: Record<string, unknown>[];
  /** ชนิดคอลัมน์ตามชื่อหัวคอลัมน์ — ไม่ระบุ = text */
  kinds?: Record<string, ExcelColumnKind>;
  /** หัวคอลัมน์ที่ต้องเน้น (เช่นคอลัมน์ติดตามเคส) */
  highlight?: string[];
  /** สีพื้นของเซลล์ตามค่า (ARGB) เช่นแยกสีตามฝ่าย */
  cellFill?: Record<string, (value: unknown) => string | undefined>;
  /** จำนวนคอลัมน์ซ้ายสุดที่ตรึงไว้ตอนเลื่อนแนวนอน */
  frozenColumns?: number;
}

const COLOR = {
  title: "FF1F2937",
  subtitle: "FF6B7280",
  header: "FF1F3864",
  headerHighlight: "FF7C2D12",
  headerText: "FFFFFFFF",
  border: "FFD1D5DB",
  zebra: "FFF8FAFC",
  highlightBody: "FFFFF7ED",
};

const FONT = "Tahoma";

const WIDTH = {
  text: { min: 8, max: 32 },
  center: { min: 8, max: 20 },
  long: { min: 20, max: 50 },
  wrap: { min: 30, max: 70 },
  money: { min: 12, max: 18 },
  number: { min: 8, max: 12 },
} as const;

/** ความยาวที่มองเห็นได้ — สระบน/ล่าง วรรณยุกต์ของไทยไม่กินที่ในแนวนอน */
const visualLength = (text: string) =>
  text.replace(/[ัิ-ฺ็-๎]/g, "").length;

const longestLine = (value: unknown, kind: ExcelColumnKind) => {
  if (value === null || value === undefined) return 0;
  if (typeof value === "number") {
    return kind === "money" ? value.toLocaleString("en-US", { minimumFractionDigits: 2 }).length : String(value).length;
  }
  return Math.max(0, ...String(value).split("\n").map(visualLength));
};

/** กว้างตามเนื้อหาจริง (ใช้ค่าเปอร์เซ็นไทล์ 90 กันแถวยาวผิดปกติแถวเดียวดึงทั้งคอลัมน์) */
const fitWidth = (header: string, values: unknown[], kind: ExcelColumnKind) => {
  const lengths = values.map((v) => longestLine(v, kind)).sort((a, b) => a - b);
  const p90 = lengths.length ? lengths[Math.min(lengths.length - 1, Math.floor(lengths.length * 0.9))] : 0;
  // หัวคอลัมน์ตัดบรรทัดได้ จึงนับแค่คำที่ยาวที่สุด ไม่ใช่ทั้งประโยค
  const headerWord = Math.max(...header.split(/\s+/).map(visualLength));
  const { min, max } = WIDTH[kind];
  return Math.min(max, Math.max(min, p90 + 2, Math.min(headerWord + 2, 18)));
};

export async function downloadStyledWorkbook(fileName: string, sheets: ExcelSheetSpec[]) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();

  for (const spec of sheets) {
    const headers = spec.rows.length ? Object.keys(spec.rows[0]) : [];
    const kindOf = (h: string): ExcelColumnKind => spec.kinds?.[h] ?? "text";
    const highlight = new Set(spec.highlight ?? []);
    const frozenColumns = spec.frozenColumns ?? 1;
    const HEADER_ROW = 4;

    const ws = wb.addWorksheet(spec.name, {
      views: [{ state: "frozen", xSplit: frozenColumns, ySplit: HEADER_ROW, showGridLines: false }],
      pageSetup: {
        paperSize: 9,
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: { left: 0.3, right: 0.3, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
        printTitlesRow: `${HEADER_ROW}:${HEADER_ROW}`,
      },
      headerFooter: { oddFooter: "&L&8&F&R&8หน้า &P / &N" },
    });

    ws.columns = headers.map((h) => ({
      key: h,
      width: fitWidth(h, spec.rows.map((r) => r[h]), kindOf(h)),
    }));

    // ---- หัวรายงาน ----
    ws.getCell("A1").value = spec.title;
    ws.getCell("A1").font = { name: FONT, size: 14, bold: true, color: { argb: COLOR.title } };
    ws.getRow(1).height = 24;
    if (spec.subtitle) {
      ws.getCell("A2").value = spec.subtitle;
      ws.getCell("A2").font = { name: FONT, size: 9, color: { argb: COLOR.subtitle } };
    }

    const thin = { style: "thin" as const, color: { argb: COLOR.border } };
    const border = { top: thin, bottom: thin, left: thin, right: thin };

    // ---- หัวตาราง ----
    const headerRow = ws.getRow(HEADER_ROW);
    headers.forEach((h, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = h;
      cell.font = { name: FONT, size: 10, bold: true, color: { argb: COLOR.headerText } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: highlight.has(h) ? COLOR.headerHighlight : COLOR.header },
      };
      cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      cell.border = border;
    });
    headerRow.height = 36;

    // ---- ข้อมูล (คอลัมน์เน้นคอลัมน์แรกเป็นตัวหนา เช่น Reason Code) ----
    spec.rows.forEach((data, idx) => {
      const row = ws.getRow(HEADER_ROW + 1 + idx);
      headers.forEach((h, i) => {
        const kind = kindOf(h);
        const cell = row.getCell(i + 1);
        const value = data[h];
        cell.value = value === undefined ? null : (value as any);
        cell.font = { name: FONT, size: 10, bold: h === spec.highlight?.[0] };
        cell.border = border;
        cell.alignment = {
          vertical: "top",
          horizontal: kind === "money" || kind === "number" ? "right" : kind === "center" ? "center" : "left",
          wrapText: kind === "wrap",
        };
        if (kind === "money") cell.numFmt = "#,##0.00";
        if (kind === "number") cell.numFmt = "#,##0";

        const fill = spec.cellFill?.[h]?.(value) ?? (highlight.has(h) && value ? COLOR.highlightBody : idx % 2 === 1 ? COLOR.zebra : undefined);
        if (fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
      });
    });

    if (headers.length) {
      ws.autoFilter = {
        from: { row: HEADER_ROW, column: 1 },
        to: { row: HEADER_ROW + spec.rows.length, column: headers.length },
      };
    }
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

/** วันที่-เวลาที่ export สำหรับบรรทัดใต้หัวรายงาน */
export const exportedAtText = (count: number) =>
  `ส่งออกเมื่อ ${new Date().toLocaleString("th-TH", { dateStyle: "long", timeStyle: "short" })}  •  จำนวน ${count.toLocaleString()} รายการ`;
