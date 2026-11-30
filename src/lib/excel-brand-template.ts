import * as XLSX from "xlsx";

export type ExcelHeaderOpts = {
  companyName?: string;
  reportTitle: string;
  subtitle?: string;
  scopeOrProperty?: string;
  meta?: { label: string; value: string | number }[];
};

/**
 * Creates standard branded header rows for Builtraa Excel exports.
 */
export function buildBrandedExcelHeader(opts: ExcelHeaderOpts): (string | number)[][] {
  const company = opts.companyName || "Builtraa";
  const dateStr = new Date().toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  const rows: (string | number)[][] = [
    ["BUILTRAA ENTERPRISE REPORTING", "", "", ""],
    ["Organization", company, "", ""],
    ["Document Title", opts.reportTitle, "", ""],
  ];

  if (opts.scopeOrProperty) {
    rows.push(["Scope / Property", opts.scopeOrProperty, "", ""]);
  }

  if (opts.subtitle) {
    rows.push(["Description", opts.subtitle, "", ""]);
  }

  rows.push(["Generated Date", dateStr, "", ""]);

  if (opts.meta && opts.meta.length > 0) {
    for (const m of opts.meta) {
      rows.push([m.label, m.value, "", ""]);
    }
  }

  rows.push(["", "", "", ""]); // clean blank spacing row
  return rows;
}

/**
 * Calculates auto column widths based on cell content lengths in an array-of-arrays.
 */
export function autoFitColumnWidths(data: (string | number | null | undefined)[][]): { wch: number }[] {
  const maxCols = Math.max(...data.map((r) => r.length), 0);
  const widths: number[] = new Array(maxCols).fill(16);

  for (const row of data) {
    for (let c = 0; c < row.length; c++) {
      const val = row[c];
      if (val != null) {
        const len = String(val).length;
        if (len + 4 > widths[c]) {
          widths[c] = Math.min(Math.max(len + 4, 16), 55);
        }
      }
    }
  }

  return widths.map((wch) => ({ wch }));
}

/**
 * Applies currency formatting ($#,##0) and percentage formatting to worksheet cells.
 * Also populates the display string (cell.w) so web viewers like Excel Online / OneDrive
 * render beautiful formatted values immediately.
 */
export function formatCurrencyCell(val: number): { v: number; t: "n"; z: string; w: string } {
  const num = Number(val) || 0;
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(num);

  return {
    v: num,
    t: "n",
    z: "$#,##0;($#,##0);$0",
    w: formatted,
  };
}

/**
 * Converts a SheetJS WorkBook to a raw Base64 string for direct email dispatch.
 */
export function getExcelBase64(wb: XLSX.WorkBook): string {
  return XLSX.write(wb, { bookType: "xlsx", type: "base64" });
}

/**
 * Triggers a browser download of the Excel workbook.
 */
export function downloadExcelWorkbook(wb: XLSX.WorkBook, filename: string) {
  const cleanName = filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`;
  XLSX.writeFile(wb, cleanName);
}
