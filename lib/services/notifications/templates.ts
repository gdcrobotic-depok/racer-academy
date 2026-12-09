import type { NotificationChannelValue, NotificationEventValue } from "./types";

export interface TemplateDefinition {
  event: NotificationEventValue;
  channel: NotificationChannelValue;
  locale: string;
  subject?: string;
  /** `{{var}}` placeholders. For WhatsApp, their order of appearance = template parameter order. */
  body: string;
  /** Pre-approved WhatsApp template name. Business-initiated messages require one. */
  providerTemplateName?: string;
}

/**
 * Built-in templates. They are seeded into notification_templates (editable in Settings);
 * the dispatcher falls back to these when no active DB row exists.
 */
export const DEFAULT_TEMPLATES: TemplateDefinition[] = [
  {
    event: "TRIAL_BOOKED",
    channel: "WHATSAPP",
    locale: "id",
    providerTemplateName: "racer_trial_booked",
    body:
      "Halo {{parentName}}, jadwal Free Trial {{courseName}} untuk {{childName}} di RACER {{branchName}} sudah terkonfirmasi: " +
      "{{trialDate}} pukul {{trialTime}}. Alamat: {{branchAddress}}. Detail jadwal: {{manageUrl}}",
  },
  {
    event: "TRIAL_BOOKED",
    channel: "EMAIL",
    locale: "id",
    subject: "Jadwal Free Trial {{childName}} terkonfirmasi",
    body:
      "Halo {{parentName}},\n\nTerima kasih telah mendaftar Free Trial di RACER Robotic & Coding Academy.\n\n" +
      "Kelas: {{courseName}}\nPeserta: {{childName}}\nJadwal: {{trialDate}}, {{trialTime}}\nLokasi: RACER {{branchName}}, {{branchAddress}}\n\n" +
      "Mohon datang 10 menit lebih awal. Semua kit robotik kami sediakan.\nDetail jadwal: {{manageUrl}}\n\nSampai jumpa!\nTim RACER",
  },
  {
    event: "TRIAL_REMINDER_24H",
    channel: "WHATSAPP",
    locale: "id",
    providerTemplateName: "racer_trial_reminder_24h",
    body: "Halo {{parentName}}, pengingat: Free Trial {{courseName}} untuk {{childName}} besok, {{trialDate}} pukul {{trialTime}} di RACER {{branchName}}. Sampai jumpa!",
  },
  {
    event: "TRIAL_REMINDER_24H",
    channel: "EMAIL",
    locale: "id",
    subject: "Pengingat: Free Trial {{childName}} besok",
    body: "Halo {{parentName}},\n\nFree Trial {{courseName}} untuk {{childName}} dijadwalkan besok, {{trialDate}} pukul {{trialTime}} di RACER {{branchName}} ({{branchAddress}}).\n\nDetail: {{manageUrl}}\n\nTim RACER",
  },
  {
    event: "TRIAL_REMINDER_2H",
    channel: "WHATSAPP",
    locale: "id",
    providerTemplateName: "racer_trial_reminder_2h",
    body: "Halo {{parentName}}, Free Trial {{childName}} dimulai pukul {{trialTime}} hari ini di RACER {{branchName}}. Lokasi: {{branchAddress}}. Kami tunggu ya!",
  },
  {
    event: "TRIAL_FOLLOW_UP",
    channel: "WHATSAPP",
    locale: "id",
    providerTemplateName: "racer_trial_follow_up",
    body:
      "Halo {{parentName}}, terima kasih {{childName}} sudah ikut Free Trial di RACER {{branchName}}! " +
      "Catatan instruktur: {{teacherFeedback}}. Rekomendasi kelas: {{recommendedCourse}}. Balas pesan ini untuk info pendaftaran.",
  },
  {
    event: "TRIAL_FOLLOW_UP",
    channel: "EMAIL",
    locale: "id",
    subject: "Hasil Free Trial {{childName}} di RACER",
    body:
      "Halo {{parentName}},\n\nTerima kasih {{childName}} sudah mengikuti Free Trial di RACER {{branchName}}.\n\n" +
      "Catatan instruktur:\n{{teacherFeedback}}\n\nRekomendasi kelas: {{recommendedCourse}}\n\n" +
      "Balas email ini atau hubungi kami untuk pendaftaran kelas reguler.\n\nTim RACER",
  },
  {
    event: "ENROLLMENT_WELCOME",
    channel: "WHATSAPP",
    locale: "id",
    providerTemplateName: "racer_enrollment_welcome",
    body:
      "Halo {{parentName}}, selamat bergabung! {{childName}} terdaftar di kelas {{courseName}} ({{batchName}}) mulai {{startDate}}. " +
      "Jadwal: {{schedule}}. Kode siswa: {{studentCode}}. Sampai jumpa di kelas!",
  },
  {
    event: "ENROLLMENT_WELCOME",
    channel: "EMAIL",
    locale: "id",
    subject: "Selamat bergabung di RACER, {{childName}}!",
    body:
      "Halo {{parentName}},\n\n{{childName}} resmi terdaftar di RACER Robotic & Coding Academy.\n\n" +
      "Kelas: {{courseName}} ({{batchName}})\nMulai: {{startDate}}\nJadwal: {{schedule}}\nKode siswa: {{studentCode}}\n\n" +
      "Absensi menggunakan QR code di kelas. Progres dan badge anak dapat dipantau lewat portal orang tua.\n\nTim RACER",
  },
  {
    event: "STUDENT_ABSENT",
    channel: "WHATSAPP",
    locale: "id",
    providerTemplateName: "racer_student_absent",
    body:
      "Halo {{parentName}}, {{childName}} tercatat tidak hadir di kelas {{courseName}} pada {{sessionDate}} pukul {{sessionTime}}. " +
      "Balas pesan ini bila perlu jadwal pengganti.",
  },
  {
    event: "BADGE_AWARDED",
    channel: "WHATSAPP",
    locale: "id",
    providerTemplateName: "racer_badge_awarded",
    body: "Halo {{parentName}}, selamat! {{childName}} mendapatkan badge \"{{badgeName}}\" di RACER. Terus semangat berkarya!",
  },
  {
    event: "INVOICE_ISSUED",
    channel: "WHATSAPP",
    locale: "id",
    providerTemplateName: "racer_invoice_issued",
    body:
      "Halo {{parentName}}, tagihan {{invoiceNumber}} untuk {{childName}} sebesar {{amount}} telah terbit dan jatuh tempo {{dueDate}}. " +
      "Bayar dengan QRIS, Virtual Account, e-wallet atau kartu: {{payUrl}}",
  },
  {
    event: "INVOICE_ISSUED",
    channel: "EMAIL",
    locale: "id",
    subject: "Tagihan {{invoiceNumber}} — RACER Academy",
    body:
      "Halo {{parentName}},\n\nTagihan {{invoiceNumber}} untuk {{childName}} telah terbit.\n\nTotal: {{amount}}\nJatuh tempo: {{dueDate}}\n\n" +
      "Bayar online (QRIS, Virtual Account, e-wallet, kartu): {{payUrl}}\n\nTerima kasih,\nTim RACER",
  },
  {
    event: "INVOICE_DUE_SOON",
    channel: "WHATSAPP",
    locale: "id",
    providerTemplateName: "racer_invoice_due_soon",
    body:
      "Halo {{parentName}}, pengingat: tagihan {{invoiceNumber}} ({{amount}}) untuk {{childName}} jatuh tempo {{dueDate}}. " +
      "Bayar di {{payUrl}}. Abaikan pesan ini bila sudah membayar.",
  },
  {
    event: "INVOICE_OVERDUE",
    channel: "WHATSAPP",
    locale: "id",
    providerTemplateName: "racer_invoice_overdue",
    body:
      "Halo {{parentName}}, tagihan {{invoiceNumber}} ({{amount}}) untuk {{childName}} telah melewati jatuh tempo {{dueDate}}. " +
      "Mohon segera dibayar di {{payUrl}} atau hubungi admin cabang bila ada kendala.",
  },
  {
    event: "INVOICE_OVERDUE",
    channel: "EMAIL",
    locale: "id",
    subject: "Tagihan {{invoiceNumber}} melewati jatuh tempo",
    body:
      "Halo {{parentName}},\n\nTagihan {{invoiceNumber}} untuk {{childName}} sebesar {{amount}} telah melewati jatuh tempo {{dueDate}}.\n\n" +
      "Bayar online: {{payUrl}}\n\nBila sudah membayar atau ada kendala, balas email ini.\n\nTim RACER",
  },
  {
    event: "PAYMENT_RECEIVED",
    channel: "WHATSAPP",
    locale: "id",
    providerTemplateName: "racer_payment_received",
    body: "Terima kasih {{parentName}}! Pembayaran {{amount}} untuk tagihan {{invoiceNumber}} ({{childName}}) telah kami terima pada {{paidDate}}.",
  },
  {
    event: "PAYMENT_RECEIVED",
    channel: "EMAIL",
    locale: "id",
    subject: "Pembayaran {{invoiceNumber}} diterima",
    body:
      "Halo {{parentName}},\n\nPembayaran sebesar {{amount}} untuk tagihan {{invoiceNumber}} ({{childName}}) telah kami terima pada {{paidDate}}.\n\n" +
      "Kuitansi dapat diunduh di {{payUrl}}\n\nTerima kasih,\nTim RACER",
  },
];

export function findDefaultTemplate(
  event: NotificationEventValue,
  channel: NotificationChannelValue,
  locale = "id",
): TemplateDefinition | undefined {
  return DEFAULT_TEMPLATES.find((t) => t.event === event && t.channel === channel && t.locale === locale);
}
