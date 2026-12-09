import "server-only";
import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import type { PnlRow, PnlTable } from "@/lib/services/accounting/report-math";

/**
 * P&L exports from the same table the page renders. Amounts stay numeric in Excel
 * (accounting number format, negatives in parentheses) so accountants can work on them.
 */

const latin1 = (s: string) => s.replace(/[–—]/g, "-").replace(/[^\x20-\xFF]/g, "");
const idr = (v: number) => {
  const s = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(Math.abs(v));
  return v < 0 ? `(${s})` : s;
};
const cell = (v: number | null, format: "idr" | "percent") =>
  v === null ? "" : format === "percent" ? `${(v * 100).toFixed(1)}%` : idr(v);

export async function pnlToXlsx(input: { title: string; subtitle: string; branchLabel: string; table: PnlTable }): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RACER Academy";
  const ws = wb.addWorksheet("Profit & loss", { views: [{ state: "frozen", xSplit: 2, ySplit: 5 }] });
  const width = input.table.columns.length + 2;

  ws.addRow([input.title]).font = { bold: true, size: 14 };
  ws.addRow([input.subtitle]);
  ws.addRow([`Branches: ${input.branchLabel}`]);
  ws.addRow([]);
  const header = ws.addRow(["Code", "Account", ...input.table.columns.map((c) => c.label)]);
  header.font = { bold: true };
  header.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF3FA" } };
    c.border = { bottom: { style: "thin" } };
  });

  for (const r of input.table.rows) {
    const row = ws.addRow([r.code ?? "", r.label, ...r.values]);
    input.table.columns.forEach((c, i) => {
      const x = row.getCell(i + 3);
      x.numFmt = c.format === "percent" ? "0.0%" : "#,##0;(#,##0);-";
    });
    if (r.kind === "section") row.font = { bold: true, color: { argb: "FF6B7280" } };
    if (r.kind === "subtotal") row.font = { bold: true };
    if (r.kind === "total" || r.kind === "grand") {
      row.font = { bold: true, size: r.kind === "grand" ? 12 : 11 };
      row.eachCell({ includeEmpty: true }, (c, col) => {
        if (col <= width) c.border = { top: { style: "thin" } };
      });
    }
  }
  ws.getColumn(1).width = 10;
  ws.getColumn(2).width = 46;
  for (let i = 3; i <= width; i++) ws.getColumn(i).width = 18;
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export function pnlToPdf(input: { title: string; subtitle: string; branchLabel: string; table: PnlTable }): ArrayBuffer {
  const cols = input.table.columns;
  const landscape = cols.length > 3;
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: landscape ? "landscape" : "portrait" });
  const pageW = landscape ? 297 : 210;
  const pageH = landscape ? 210 : 297;
  const left = 12;
  const right = pageW - 12;
  const labelW = cols.length > 8 ? 58 : 80;
  const colW = (right - left - labelW) / cols.length;
  const fontSize = cols.length > 8 ? 6.5 : cols.length > 4 ? 7.5 : 9;
  let y = 16;

  const header = () => {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(13);
    pdf.text(latin1(input.title), left, y);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8.5);
    pdf.setTextColor(107, 114, 128);
    pdf.text(latin1(`${input.subtitle}  ·  Branches: ${input.branchLabel}`), left, y + 5);
    pdf.setTextColor(31, 41, 55);
    y += 12;
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(fontSize);
    pdf.text("Account", left, y);
    cols.forEach((c, i) => pdf.text(latin1(c.label), left + labelW + colW * (i + 1) - 1, y, { align: "right" }));
    pdf.setDrawColor(200);
    pdf.line(left, y + 1.5, right, y + 1.5);
    y += 5;
  };
  header();

  const drawRow = (r: PnlRow) => {
    if (y > pageH - 14) {
      pdf.addPage();
      y = 16;
      header();
    }
    const strong = r.kind !== "line";
    pdf.setFont("helvetica", strong ? "bold" : "normal");
    pdf.setFontSize(fontSize);
    if (r.kind === "section") pdf.setTextColor(107, 114, 128);
    const label = r.kind === "line" ? `${r.code ? `${r.code}  ` : ""}${r.label}` : r.label;
    const maxChars = Math.floor(labelW / (fontSize * 0.19));
    pdf.text(latin1(label.length > maxChars ? `${label.slice(0, maxChars - 1)}…` : label), left + (r.kind === "line" ? 3 : 0), y);
    pdf.setTextColor(31, 41, 55);
    r.values.forEach((v, i) => {
      const text = cell(v, cols[i]!.format);
      if (v !== null && v < 0 && cols[i]!.format === "idr") pdf.setTextColor(185, 28, 28);
      pdf.text(text, left + labelW + colW * (i + 1) - 1, y, { align: "right" });
      pdf.setTextColor(31, 41, 55);
    });
    if (r.kind === "total" || r.kind === "grand") {
      pdf.setDrawColor(r.kind === "grand" ? 60 : 200);
      pdf.line(left, y - 3.6, right, y - 3.6);
    }
    y += r.kind === "section" ? 5.5 : 4.6;
  };
  input.table.rows.forEach(drawRow);
  return pdf.output("arraybuffer");
}
