import "server-only";
import { jsPDF } from "jspdf";
import { DAY_LABEL } from "@/lib/constants/schools";
import type { getContract } from "@/lib/services/schools/contract.service";
import { parseWeeklySchedule } from "@/lib/services/schools/contract.service";
import type { getSchoolInvoice } from "@/lib/services/schools/school-billing.service";
import { instalmentPlan } from "@/lib/services/schools/school-math";
import { dateKeyOfDateColumn, formatDate } from "@/lib/utils/dates";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { brandLogo, latin1 } from "./invoice-pdf";

const BRAND: [number, number, number] = [226, 85, 43];
const INK: [number, number, number] = [31, 41, 55];
const MUTED: [number, number, number] = [107, 114, 128];
const day = (d: Date) => formatDate(d, "UTC").replace(/^[^,]+, /, "");

type Invoice = NonNullable<Awaited<ReturnType<typeof getSchoolInvoice>>>;
type Contract = NonNullable<Awaited<ReturnType<typeof getContract>>>;

function writer(pdf: jsPDF) {
  return (value: string, x: number, y: number, opts?: { align?: "left" | "right" | "center"; size?: number; bold?: boolean; color?: [number, number, number] }) => {
    pdf.setFont("helvetica", opts?.bold ? "bold" : "normal");
    pdf.setFontSize(opts?.size ?? 10);
    pdf.setTextColor(...(opts?.color ?? INK));
    pdf.text(latin1(value), x, y, { align: opts?.align ?? "left" });
  };
}

function header(pdf: jsPDF, branch: { name: string; address: string | null; phone: string | null; email: string | null }, title: string, number: string) {
  const text = writer(pdf);
  pdf.setFillColor(...BRAND);
  pdf.rect(0, 0, 210, 6, "F");
  const logo = brandLogo();
  if (logo) pdf.addImage(logo, "PNG", 18, 11, 22, 22);
  const x = logo ? 44 : 18;
  text("RACER Robotic & Coding Academy", x, 20, { size: 15, bold: true });
  text(title, 192, 20, { size: 15, bold: true, align: "right", color: BRAND });
  text(`Cabang ${branch.name}`, x, 26, { color: MUTED });
  text(number, 192, 26, { align: "right", bold: true });
  if (branch.address) text(branch.address, x, 31, { color: MUTED, size: 9 });
  const contact = [branch.phone, branch.email].filter(Boolean).join(" · ");
  if (contact) text(contact, x, 36, { color: MUTED, size: 9 });
}

/** A4 invoice to a school (B2B), with bank-transfer instructions and tax lines. */
export function buildSchoolInvoicePdf(inv: Invoice): ArrayBuffer {
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const text = writer(pdf);
  const left = 18;
  const right = 192;
  const paidInFull = inv.status === "PAID";
  header(pdf, inv.branch, paidInFull ? "KUITANSI" : "INVOICE", inv.number);
  text(`Tanggal: ${day(inv.issueDate)}`, right, 31, { align: "right", size: 9 });
  text(`Jatuh tempo: ${day(inv.dueDate)}`, right, 36, { align: "right", size: 9 });

  let y = 48;
  text("DITAGIHKAN KEPADA", left, y, { size: 8, bold: true, color: MUTED });
  if (inv.contract) text("KONTRAK", 120, y, { size: 8, bold: true, color: MUTED });
  y += 5;
  text(inv.school.name, left, y, { bold: true });
  if (inv.contract) text(inv.contract.number, 120, y, { bold: true });
  y += 5;
  const contact = inv.school.contacts[0];
  if (contact) {
    text(`u.p. ${contact.fullName}${contact.position ? `, ${contact.position}` : ""}`, left, y, { size: 9, color: MUTED });
  }
  if (inv.contract) text(inv.contract.title.slice(0, 60), 120, y, { size: 9, color: MUTED });
  y += 4.5;
  const addr = [inv.school.address, inv.school.city].filter(Boolean).join(", ");
  if (addr) {
    const lines = pdf.splitTextToSize(latin1(addr), 95) as string[];
    text(lines.join("\n"), left, y, { size: 9, color: MUTED });
    y += 4.5 * (lines.length - 1);
  }
  if (inv.periodStart) text(`Periode: ${day(inv.periodStart)}${inv.periodEnd ? ` - ${day(inv.periodEnd)}` : ""}`, 120, y, { size: 9, color: MUTED });
  if (inv.school.npwp) {
    y += 4.5;
    text(`NPWP ${inv.school.npwp}`, left, y, { size: 9, color: MUTED });
  }

  y += 10;
  const cols = { desc: left, qty: 128, price: 156, amount: right };
  pdf.setFillColor(243, 244, 246);
  pdf.rect(left - 2, y - 5, right - left + 4, 8, "F");
  text("Deskripsi", cols.desc, y, { size: 9, bold: true });
  text("Qty", cols.qty, y, { size: 9, bold: true, align: "right" });
  text("Harga", cols.price, y, { size: 9, bold: true, align: "right" });
  text("Jumlah", cols.amount, y, { size: 9, bold: true, align: "right" });
  y += 8;
  for (const l of inv.lines) {
    const lines = pdf.splitTextToSize(latin1(l.description), cols.qty - cols.desc - 14) as string[];
    text(lines.join("\n"), cols.desc, y, { size: 9 });
    text(String(l.quantity), cols.qty, y, { size: 9, align: "right" });
    text(formatIDR(toRupiah(l.unitPrice)), cols.price, y, { size: 9, align: "right" });
    text(formatIDR(toRupiah(l.amount)), cols.amount, y, { size: 9, align: "right" });
    y += 4.5 * lines.length;
    pdf.setDrawColor(229, 231, 235);
    pdf.line(left - 2, y - 1.5, right + 2, y - 1.5);
    y += 4;
  }

  y += 2;
  const row = (label: string, value: string, bold = false) => {
    text(label, 156, y, { size: 10, bold, align: "right" });
    text(value, right, y, { size: 10, bold, align: "right" });
    y += 6;
  };
  row("Subtotal", formatIDR(toRupiah(inv.subtotal)));
  if (toRupiah(inv.taxAmount)) row("PPN", formatIDR(toRupiah(inv.taxAmount)));
  row("Total", formatIDR(toRupiah(inv.total)), true);
  const settled = toRupiah(inv.amountPaid);
  if (settled) row("Diterima", `-${formatIDR(settled)}`);
  row("Sisa tagihan", formatIDR(inv.status === "VOID" ? 0 : toRupiah(inv.total) - settled), true);

  const payments = inv.payments.filter((p) => p.status === "POSTED");
  if (payments.length) {
    y += 2;
    text("PEMBAYARAN", left, y, { size: 8, bold: true, color: MUTED });
    y += 5;
    for (const p of payments) {
      const pph = toRupiah(p.withholdingAmount);
      text(`${day(p.paymentDate)}  ·  ${p.number}  ·  ${formatIDR(toRupiah(p.amount))}${pph ? ` + PPh 23 ${formatIDR(pph)}` : ""}`, left, y, { size: 9 });
      y += 5;
    }
  }

  y = Math.max(y + 8, 240);
  if (!paidInFull && inv.status !== "VOID") {
    text("Pembayaran melalui transfer bank ke rekening RACER sesuai informasi dari bagian keuangan.", left, y, { size: 9, bold: true });
    y += 5;
    text(`Mohon cantumkan nomor invoice ${inv.number} pada berita transfer. Bukti potong PPh 23 (bila ada) mohon dikirimkan.`, left, y, { size: 9 });
    y += 6;
  }
  if (inv.notes) {
    const notes = pdf.splitTextToSize(latin1(inv.notes), right - left) as string[];
    text(notes.join("\n"), left, y, { size: 8, color: MUTED });
  }
  if (inv.status === "VOID") text("DIBATALKAN", 105, 150, { size: 40, bold: true, align: "center", color: [220, 38, 38] });
  text("Dokumen ini dibuat otomatis oleh sistem RACER.", left, 287, { size: 7, color: MUTED });
  return pdf.output("arraybuffer");
}

/** Programme agreement (Perjanjian Kerja Sama) summarising the commercial terms, for signature. */
export function buildContractPdf(c: Contract): ArrayBuffer {
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const text = writer(pdf);
  const left = 18;
  const right = 192;
  header(pdf, c.branch, "PERJANJIAN", c.number);

  let y = 50;
  text("PERJANJIAN KERJA SAMA PROGRAM EKSTRAKURIKULER", 105, y, { size: 12, bold: true, align: "center" });
  y += 6;
  text(`${c.title} · Tahun Ajaran ${c.academicYear}${c.termLabel ? ` · ${c.termLabel}` : ""}`, 105, y, { size: 10, align: "center", color: MUTED });
  y += 10;

  const para = (label: string, body: string) => {
    text(label, left, y, { size: 9, bold: true, color: MUTED });
    y += 5;
    const lines = pdf.splitTextToSize(latin1(body), right - left) as string[];
    text(lines.join("\n"), left, y, { size: 10 });
    y += 5 * lines.length + 3;
    if (y > 260) {
      pdf.addPage();
      y = 20;
    }
  };

  const contact = c.school.contacts.find((k) => !k.isBilling) ?? c.school.contacts[0];
  para(
    "PARA PIHAK",
    `Pihak Pertama: RACER Robotic & Coding Academy, Cabang ${c.branch.name}.\nPihak Kedua: ${c.school.name}${c.school.address ? `, ${c.school.address}` : ""}${c.school.city ? `, ${c.school.city}` : ""}${contact ? `, diwakili oleh ${contact.fullName}${contact.position ? ` (${contact.position})` : ""}` : ""}.`,
  );
  const schedule = parseWeeklySchedule(c.weeklySchedule)
    .map((s) => `${DAY_LABEL[s.dayOfWeek]} ${s.startTime}-${s.endTime}`)
    .join(", ");
  para(
    "PROGRAM",
    `Kurikulum ${c.course.name} (${c.course.code}). Periode ${day(c.startDate)} s.d. ${day(c.endDate)}, setiap ${schedule}${c.location ? ` di ${c.location}` : ""}. Perkiraan ${c.plannedSessions ?? "-"} pertemuan, kapasitas maksimal ${c.maxStudents} siswa. Instruktur: ${c.teacherName}. RACER menyediakan instruktur, kurikulum dan kit robotik selama pertemuan.`,
  );

  let pricing: string;
  if (c.pricingModel === "PER_STUDENT_MONTHLY") {
    pricing = `Biaya ${formatIDR(toRupiah(c.pricePerStudent))} per siswa per bulan${c.minBilledStudents ? `, dengan minimum ${c.minBilledStudents} siswa ditagihkan per bulan` : ""}. Tagihan diterbitkan setiap awal bulan sesuai jumlah siswa terdaftar pada bulan tersebut; bulan yang tidak penuh dihitung prorata per hari.`;
  } else {
    const plan = instalmentPlan({ startKey: dateKeyOfDateColumn(c.startDate), endKey: dateKeyOfDateColumn(c.endDate), flatFee: toRupiah(c.flatFee), count: c.installments });
    pricing = `Biaya paket ${formatIDR(toRupiah(c.flatFee))} untuk seluruh periode, dibayar dalam ${plan.length} angsuran: ${plan.map((p) => `${p.number}) ${p.issueDate} ${formatIDR(p.amount)}`).join("; ")}.`;
  }
  const tax = Number(c.taxPercent);
  para("BIAYA & PEMBAYARAN", `${pricing} ${tax ? `Harga belum termasuk PPN ${tax}%.` : "Harga tidak dikenakan PPN."} Pembayaran paling lambat ${c.paymentTermDays} hari setelah tanggal invoice melalui transfer bank. Pemotongan PPh 23 (bila berlaku) disertai bukti potong.`);
  if (c.notes) para("KETENTUAN LAIN", c.notes);
  para(
    "PENGAKHIRAN",
    "Perjanjian berakhir pada akhir periode, atau lebih awal atas kesepakatan tertulis para pihak. Pertemuan yang telah terlaksana dan tagihan yang telah terbit tetap wajib dibayar.",
  );

  y = Math.max(y + 10, 225);
  text("Pihak Pertama", 50, y, { align: "center", size: 10 });
  text("Pihak Kedua", 160, y, { align: "center", size: 10 });
  y += 28;
  pdf.setDrawColor(...MUTED);
  pdf.line(22, y, 78, y);
  pdf.line(132, y, 188, y);
  y += 5;
  text(`RACER ${c.branch.name}`, 50, y, { align: "center", size: 9 });
  text(c.signedByName ?? contact?.fullName ?? c.school.name, 160, y, { align: "center", size: 9 });
  if (c.signedAt) {
    y += 5;
    text(`Ditandatangani ${day(c.signedAt)}`, 160, y, { align: "center", size: 8, color: MUTED });
  }
  text(`Dokumen ${c.number} dibuat oleh sistem RACER.`, left, 287, { size: 7, color: MUTED });
  return pdf.output("arraybuffer");
}
