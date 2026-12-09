import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { jsPDF } from "jspdf";
import { INVOICE_STATUS_LABEL_ID, PAYMENT_METHOD_LABEL, type InvoiceStatusValue } from "@/lib/constants/billing";
import type { InvoiceDocument } from "@/lib/services/billing/invoice.service";
import { outstandingOf } from "@/lib/services/billing/invoice-math";
import { formatDate } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";

const BRAND: [number, number, number] = [226, 85, 43];
const INK: [number, number, number] = [31, 41, 55];
const MUTED: [number, number, number] = [107, 114, 128];

// Standard PDF fonts are WinAnsi: keep text to Latin-1 (no em dashes / emoji).
export const latin1 = (s: string) => s.replace(/[–—]/g, "-").replace(/[^\x20-\xFF]/g, "");
const day = (d: Date) => formatDate(d, "UTC").replace(/^[^,]+, /, ""); // drop weekday

/** Brand emblem as a data URL, read once (public/brand/racer-logo-256.png). Null if missing. */
let logoDataUrl: string | null | undefined;
export function brandLogo(): string | null {
  if (logoDataUrl === undefined) {
    try {
      const png = readFileSync(path.join(process.cwd(), "public", "brand", "racer-logo-256.png"));
      logoDataUrl = `data:image/png;base64,${png.toString("base64")}`;
    } catch {
      logoDataUrl = null;
    }
  }
  return logoDataUrl;
}

/** A4 invoice; becomes a receipt ("KUITANSI") once fully paid. */
export function buildInvoicePdf(doc: InvoiceDocument, payUrl: string): ArrayBuffer {
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const left = 18;
  const right = 192;
  let y = 20;

  const text = (value: string, x: number, yy: number, opts?: { align?: "left" | "right"; size?: number; bold?: boolean; color?: [number, number, number] }) => {
    pdf.setFont("helvetica", opts?.bold ? "bold" : "normal");
    pdf.setFontSize(opts?.size ?? 10);
    pdf.setTextColor(...(opts?.color ?? INK));
    pdf.text(latin1(value), x, yy, { align: opts?.align ?? "left" });
  };

  const total = toRupiah(doc.total);
  const paid = toRupiah(doc.amountPaid) + toRupiah(doc.creditedAmount);
  const balance = outstandingOf(doc);
  const isReceipt = doc.status === "PAID";

  // ── Header ──────────────────────────────────────────────────────────────────
  pdf.setFillColor(...BRAND);
  pdf.rect(0, 0, 210, 6, "F");
  const logo = brandLogo();
  if (logo) pdf.addImage(logo, "PNG", left, 11, 22, 22);
  const brandX = logo ? left + 26 : left;
  text("RACER Robotic & Coding Academy", brandX, y, { size: 15, bold: true });
  text(isReceipt ? "KUITANSI" : "INVOICE", right, y, { size: 15, bold: true, align: "right", color: BRAND });
  y += 6;
  text(`Cabang ${doc.branch.name}`, brandX, y, { color: MUTED });
  text(doc.number, right, y, { align: "right", bold: true });
  y += 5;
  if (doc.branch.address) text(doc.branch.address, brandX, y, { color: MUTED, size: 9 });
  text(`Tanggal: ${day(doc.issueDate)}`, right, y, { align: "right", size: 9 });
  y += 5;
  const contact = [doc.branch.phone, doc.branch.email].filter(Boolean).join(" · ");
  if (contact) text(contact, brandX, y, { color: MUTED, size: 9 });
  text(`Jatuh tempo: ${day(doc.dueDate)}`, right, y, { align: "right", size: 9 });
  y += 5;
  text(`Status: ${INVOICE_STATUS_LABEL_ID[doc.status as InvoiceStatusValue] ?? doc.status}`, right, y, { align: "right", size: 9, bold: true });

  // ── Bill to ─────────────────────────────────────────────────────────────────
  y += 10;
  text("DITAGIHKAN KEPADA", left, y, { size: 8, bold: true, color: MUTED });
  if (doc.student) text("SISWA", 110, y, { size: 8, bold: true, color: MUTED });
  y += 5;
  text(doc.guardian.fullName, left, y, { bold: true });
  if (doc.student) text(`${doc.student.fullName} (${doc.student.studentCode})`, 110, y, { bold: true });
  y += 5;
  text(doc.guardian.phone, left, y, { size: 9, color: MUTED });
  if (doc.periodStart) {
    text(`Periode: ${day(doc.periodStart)}${doc.periodEnd ? ` - ${day(doc.periodEnd)}` : ""}`, 110, y, { size: 9, color: MUTED });
  }
  if (doc.guardian.email) {
    y += 4.5;
    text(doc.guardian.email, left, y, { size: 9, color: MUTED });
  }

  // ── Items ───────────────────────────────────────────────────────────────────
  y += 10;
  const cols = { desc: left, qty: 122, price: 150, amount: right };
  pdf.setFillColor(243, 244, 246);
  pdf.rect(left - 2, y - 5, right - left + 4, 8, "F");
  text("Deskripsi", cols.desc, y, { size: 9, bold: true });
  text("Qty", cols.qty, y, { size: 9, bold: true, align: "right" });
  text("Harga", cols.price, y, { size: 9, bold: true, align: "right" });
  text("Jumlah", cols.amount, y, { size: 9, bold: true, align: "right" });
  y += 8;

  for (const item of doc.items) {
    const lines = pdf.splitTextToSize(latin1(item.description), cols.qty - cols.desc - 12) as string[];
    text(lines.join("\n"), cols.desc, y, { size: 9 });
    text(String(Number(item.quantity)), cols.qty, y, { size: 9, align: "right" });
    text(formatIDR(toRupiah(item.unitPrice)), cols.price, y, { size: 9, align: "right" });
    text(formatIDR(toRupiah(item.amount)), cols.amount, y, { size: 9, align: "right" });
    const discount = toRupiah(item.discount);
    y += 4.5 * lines.length;
    if (discount > 0) {
      text(`Diskon -${formatIDR(discount)}`, cols.desc, y, { size: 8, color: MUTED });
      y += 4.5;
    }
    pdf.setDrawColor(229, 231, 235);
    pdf.line(left - 2, y - 1.5, right + 2, y - 1.5);
    y += 4;
    if (y > 250) {
      pdf.addPage();
      y = 20;
    }
  }

  // ── Totals ──────────────────────────────────────────────────────────────────
  y += 2;
  const row = (label: string, value: string, bold = false) => {
    text(label, 150, y, { size: 10, bold, align: "right" });
    text(value, right, y, { size: 10, bold, align: "right" });
    y += 6;
  };
  row("Subtotal", formatIDR(toRupiah(doc.subtotal)));
  if (toRupiah(doc.discountTotal) > 0) row("Diskon", `-${formatIDR(toRupiah(doc.discountTotal))}`);
  if (toRupiah(doc.taxTotal) > 0) row("Pajak", formatIDR(toRupiah(doc.taxTotal)));
  row("Total", formatIDR(total), true);
  if (paid > 0) row("Dibayar", `-${formatIDR(paid)}`);
  row("Sisa tagihan", formatIDR(balance), true);

  // ── Payments & footer ───────────────────────────────────────────────────────
  if (doc.payments.length > 0) {
    y += 4;
    text("PEMBAYARAN", left, y, { size: 8, bold: true, color: MUTED });
    y += 5;
    for (const p of doc.payments) {
      text(
        `${p.paidAt ? day(p.paidAt) : "-"}  ·  ${PAYMENT_METHOD_LABEL[p.method] ?? p.method}  ·  ${formatIDR(toRupiah(p.amount))}`,
        left,
        y,
        { size: 9 },
      );
      y += 5;
    }
  }

  y = Math.max(y + 8, 255);
  if (balance > 0 && doc.status !== "VOID") {
    text("Bayar online (QRIS, Virtual Account, e-wallet, kartu):", left, y, { size: 9, bold: true });
    y += 5;
    text(payUrl, left, y, { size: 9, color: BRAND });
    y += 6;
  }
  if (doc.notes) {
    const notes = pdf.splitTextToSize(latin1(doc.notes), right - left) as string[];
    text(notes.join("\n"), left, y, { size: 8, color: MUTED });
  }
  text("Dokumen ini dibuat otomatis oleh sistem RACER dan sah tanpa tanda tangan.", left, 287, { size: 7, color: MUTED });

  return pdf.output("arraybuffer");
}

export function pdfResponse(buffer: ArrayBuffer, number: string, download: boolean) {
  const filename = `${number.replace(/[^A-Za-z0-9-]/g, "-")}.pdf`;
  return new Response(buffer, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
