import type {
  AccountSubtype,
  AccountType,
  CashFlowCategory,
  NormalBalance,
} from "../../lib/generated/prisma/client";

export interface CoaSeed {
  code: string;
  name: string;
  type: AccountType;
  subtype: AccountSubtype;
  normalBalance: NormalBalance;
  cashFlowCategory?: CashFlowCategory;
  parentCode?: string;
  isPostable?: boolean;
  /** Stable key used by posting rules; never change once in production. */
  systemKey?: string;
}

const header = (
  code: string,
  name: string,
  type: AccountType,
  subtype: AccountSubtype,
  normalBalance: NormalBalance,
  parentCode?: string,
): CoaSeed => ({ code, name, type, subtype, normalBalance, parentCode, isPostable: false });

/**
 * Chart of Accounts for a robotics & coding training centre (Indonesia, IDR).
 * Branch is a dimension on journal lines, so one COA serves every branch.
 */
export const chartOfAccounts: CoaSeed[] = [
  // ── 1 ASSETS ────────────────────────────────────────────────────────────────
  header("1-0000", "Aset", "ASSET", "CURRENT_ASSET", "DEBIT"),
  header("1-1000", "Aset Lancar", "ASSET", "CURRENT_ASSET", "DEBIT", "1-0000"),
  { code: "1-1100", name: "Kas Kecil (Petty Cash)", type: "ASSET", subtype: "CURRENT_ASSET", normalBalance: "DEBIT", cashFlowCategory: "CASH_EQUIVALENT", parentCode: "1-1000", systemKey: "CASH_ON_HAND" },
  { code: "1-1200", name: "Bank Operasional", type: "ASSET", subtype: "CURRENT_ASSET", normalBalance: "DEBIT", cashFlowCategory: "CASH_EQUIVALENT", parentCode: "1-1000", systemKey: "BANK_OPERATING" },
  { code: "1-1300", name: "Kliring Payment Gateway (Midtrans/Xendit)", type: "ASSET", subtype: "CURRENT_ASSET", normalBalance: "DEBIT", cashFlowCategory: "CASH_EQUIVALENT", parentCode: "1-1000", systemKey: "GATEWAY_CLEARING" },
  { code: "1-1400", name: "Piutang Biaya Kursus", type: "ASSET", subtype: "CURRENT_ASSET", normalBalance: "DEBIT", cashFlowCategory: "OPERATING", parentCode: "1-1000", systemKey: "AR_TUITION" },
  { code: "1-1410", name: "Piutang Sekolah (Ekstrakurikuler)", type: "ASSET", subtype: "CURRENT_ASSET", normalBalance: "DEBIT", cashFlowCategory: "OPERATING", parentCode: "1-1000", systemKey: "AR_SCHOOLS" },
  { code: "1-1450", name: "Cadangan Piutang Tak Tertagih", type: "ASSET", subtype: "CONTRA_ASSET", normalBalance: "CREDIT", cashFlowCategory: "OPERATING", parentCode: "1-1000", systemKey: "AR_ALLOWANCE" },
  { code: "1-1500", name: "Persediaan Kit & Komponen", type: "ASSET", subtype: "CURRENT_ASSET", normalBalance: "DEBIT", cashFlowCategory: "OPERATING", parentCode: "1-1000", systemKey: "INVENTORY_KITS" },
  { code: "1-1600", name: "Sewa Dibayar Dimuka", type: "ASSET", subtype: "CURRENT_ASSET", normalBalance: "DEBIT", cashFlowCategory: "OPERATING", parentCode: "1-1000", systemKey: "PREPAID_RENT" },
  { code: "1-1700", name: "Uang Muka Pajak (PPh 23 / PPN Masukan)", type: "ASSET", subtype: "CURRENT_ASSET", normalBalance: "DEBIT", cashFlowCategory: "OPERATING", parentCode: "1-1000", systemKey: "TAX_PREPAID" },

  header("1-2000", "Aset Tetap", "ASSET", "FIXED_ASSET", "DEBIT", "1-0000"),
  { code: "1-2100", name: "Peralatan Lab Robotik (LEGO Spike, Arduino, ROS robots)", type: "ASSET", subtype: "FIXED_ASSET", normalBalance: "DEBIT", cashFlowCategory: "INVESTING", parentCode: "1-2000", systemKey: "FA_LAB_EQUIPMENT" },
  { code: "1-2200", name: "Komputer & Laptop", type: "ASSET", subtype: "FIXED_ASSET", normalBalance: "DEBIT", cashFlowCategory: "INVESTING", parentCode: "1-2000", systemKey: "FA_COMPUTERS" },
  { code: "1-2300", name: "Furnitur & Renovasi Kelas", type: "ASSET", subtype: "FIXED_ASSET", normalBalance: "DEBIT", cashFlowCategory: "INVESTING", parentCode: "1-2000" },
  { code: "1-2900", name: "Akumulasi Penyusutan", type: "ASSET", subtype: "CONTRA_ASSET", normalBalance: "CREDIT", cashFlowCategory: "OPERATING", parentCode: "1-2000", systemKey: "ACCUM_DEPRECIATION" },

  // ── 2 LIABILITIES ───────────────────────────────────────────────────────────
  header("2-0000", "Liabilitas", "LIABILITY", "CURRENT_LIABILITY", "CREDIT"),
  { code: "2-1100", name: "Utang Usaha (Vendor)", type: "LIABILITY", subtype: "CURRENT_LIABILITY", normalBalance: "CREDIT", cashFlowCategory: "OPERATING", parentCode: "2-0000", systemKey: "AP" },
  { code: "2-1200", name: "Pendapatan Diterima Dimuka (Paket Term)", type: "LIABILITY", subtype: "CURRENT_LIABILITY", normalBalance: "CREDIT", cashFlowCategory: "OPERATING", parentCode: "2-0000", systemKey: "DEFERRED_TUITION" },
  { code: "2-1300", name: "Utang Gaji Instruktur & Staf", type: "LIABILITY", subtype: "CURRENT_LIABILITY", normalBalance: "CREDIT", cashFlowCategory: "OPERATING", parentCode: "2-0000", systemKey: "ACCRUED_SALARIES" },
  { code: "2-1400", name: "Utang Pajak (PPh 21/23, PPN Keluaran)", type: "LIABILITY", subtype: "CURRENT_LIABILITY", normalBalance: "CREDIT", cashFlowCategory: "OPERATING", parentCode: "2-0000", systemKey: "TAX_PAYABLE" },
  { code: "2-1500", name: "Deposit / Kelebihan Bayar Orang Tua", type: "LIABILITY", subtype: "CURRENT_LIABILITY", normalBalance: "CREDIT", cashFlowCategory: "OPERATING", parentCode: "2-0000", systemKey: "CUSTOMER_CREDIT" },
  { code: "2-2100", name: "Utang Bank Jangka Panjang", type: "LIABILITY", subtype: "LONG_TERM_LIABILITY", normalBalance: "CREDIT", cashFlowCategory: "FINANCING", parentCode: "2-0000" },

  // ── 3 EQUITY ────────────────────────────────────────────────────────────────
  header("3-0000", "Ekuitas", "EQUITY", "EQUITY", "CREDIT"),
  { code: "3-1000", name: "Modal Pemilik", type: "EQUITY", subtype: "EQUITY", normalBalance: "CREDIT", cashFlowCategory: "FINANCING", parentCode: "3-0000", systemKey: "OWNER_CAPITAL" },
  { code: "3-2000", name: "Prive / Dividen", type: "EQUITY", subtype: "EQUITY", normalBalance: "DEBIT", cashFlowCategory: "FINANCING", parentCode: "3-0000", systemKey: "OWNER_DRAWINGS" },
  { code: "3-3000", name: "Laba Ditahan", type: "EQUITY", subtype: "EQUITY", normalBalance: "CREDIT", parentCode: "3-0000", systemKey: "RETAINED_EARNINGS" },
  { code: "3-9000", name: "Ikhtisar Laba Rugi Tahun Berjalan", type: "EQUITY", subtype: "EQUITY", normalBalance: "CREDIT", parentCode: "3-0000", systemKey: "CURRENT_EARNINGS" },

  // ── 4 REVENUE ───────────────────────────────────────────────────────────────
  header("4-0000", "Pendapatan", "REVENUE", "OPERATING_REVENUE", "CREDIT"),
  { code: "4-1100", name: "Pendapatan Kursus – Langganan Bulanan", type: "REVENUE", subtype: "OPERATING_REVENUE", normalBalance: "CREDIT", parentCode: "4-0000", systemKey: "REV_TUITION_MONTHLY" },
  { code: "4-1200", name: "Pendapatan Kursus – Paket Term", type: "REVENUE", subtype: "OPERATING_REVENUE", normalBalance: "CREDIT", parentCode: "4-0000", systemKey: "REV_TUITION_TERM" },
  { code: "4-1300", name: "Biaya Pendaftaran", type: "REVENUE", subtype: "OPERATING_REVENUE", normalBalance: "CREDIT", parentCode: "4-0000", systemKey: "REV_REGISTRATION" },
  { code: "4-1400", name: "Penjualan Kit Robotik", type: "REVENUE", subtype: "OPERATING_REVENUE", normalBalance: "CREDIT", parentCode: "4-0000", systemKey: "REV_KIT_SALES" },
  { code: "4-1500", name: "Sewa Kit", type: "REVENUE", subtype: "OPERATING_REVENUE", normalBalance: "CREDIT", parentCode: "4-0000", systemKey: "REV_KIT_RENTAL" },
  { code: "4-1600", name: "Biaya Kompetisi & Event", type: "REVENUE", subtype: "OPERATING_REVENUE", normalBalance: "CREDIT", parentCode: "4-0000", systemKey: "REV_EVENTS" },
  { code: "4-1700", name: "Holiday Camp & Workshop", type: "REVENUE", subtype: "OPERATING_REVENUE", normalBalance: "CREDIT", parentCode: "4-0000", systemKey: "REV_WORKSHOP" },
  { code: "4-1800", name: "Pendapatan Ekstrakurikuler Sekolah", type: "REVENUE", subtype: "OPERATING_REVENUE", normalBalance: "CREDIT", parentCode: "4-0000", systemKey: "REV_EXTRACURRICULAR" },
  { code: "4-1900", name: "Potongan Harga (Diskon Saudara / Early Bird)", type: "REVENUE", subtype: "CONTRA_REVENUE", normalBalance: "DEBIT", parentCode: "4-0000", systemKey: "REV_DISCOUNTS" },
  { code: "4-9000", name: "Pendapatan Lain-lain (Bunga Bank)", type: "REVENUE", subtype: "OTHER_INCOME", normalBalance: "CREDIT", parentCode: "4-0000", systemKey: "OTHER_INCOME" },

  // ── 5 COST OF SERVICE ───────────────────────────────────────────────────────
  header("5-0000", "Beban Pokok Layanan", "EXPENSE", "COST_OF_SERVICE", "DEBIT"),
  { code: "5-1100", name: "Gaji Instruktur Tetap", type: "EXPENSE", subtype: "COST_OF_SERVICE", normalBalance: "DEBIT", parentCode: "5-0000", systemKey: "EXP_INSTRUCTOR_SALARY" },
  { code: "5-1200", name: "Honor Instruktur Freelance (per Sesi)", type: "EXPENSE", subtype: "COST_OF_SERVICE", normalBalance: "DEBIT", parentCode: "5-0000", systemKey: "EXP_INSTRUCTOR_FREELANCE" },
  { code: "5-1300", name: "HPP Kit Terjual", type: "EXPENSE", subtype: "COST_OF_SERVICE", normalBalance: "DEBIT", parentCode: "5-0000", systemKey: "COGS_KITS" },
  { code: "5-1400", name: "Komponen Habis Pakai (Sensor, Baterai, Kabel, Filamen)", type: "EXPENSE", subtype: "COST_OF_SERVICE", normalBalance: "DEBIT", parentCode: "5-0000", systemKey: "EXP_CONSUMABLES" },
  { code: "5-1500", name: "Lisensi Kurikulum & Software", type: "EXPENSE", subtype: "COST_OF_SERVICE", normalBalance: "DEBIT", parentCode: "5-0000", systemKey: "EXP_LICENSES" },

  // ── 6 OPERATING EXPENSES ────────────────────────────────────────────────────
  header("6-0000", "Beban Operasional", "EXPENSE", "OPERATING_EXPENSE", "DEBIT"),
  { code: "6-1100", name: "Gaji Staf Admin & Manajemen", type: "EXPENSE", subtype: "OPERATING_EXPENSE", normalBalance: "DEBIT", parentCode: "6-0000", systemKey: "EXP_ADMIN_SALARY" },
  { code: "6-1200", name: "Sewa Tempat", type: "EXPENSE", subtype: "OPERATING_EXPENSE", normalBalance: "DEBIT", parentCode: "6-0000", systemKey: "EXP_RENT" },
  { code: "6-1300", name: "Listrik & Air", type: "EXPENSE", subtype: "OPERATING_EXPENSE", normalBalance: "DEBIT", parentCode: "6-0000", systemKey: "EXP_UTILITIES" },
  { code: "6-1400", name: "Internet & Telekomunikasi", type: "EXPENSE", subtype: "OPERATING_EXPENSE", normalBalance: "DEBIT", parentCode: "6-0000", systemKey: "EXP_INTERNET" },
  { code: "6-1500", name: "Perawatan & Perbaikan Kit / Komponen", type: "EXPENSE", subtype: "OPERATING_EXPENSE", normalBalance: "DEBIT", parentCode: "6-0000", systemKey: "EXP_KIT_MAINTENANCE" },
  { code: "6-1600", name: "Pemasaran & Iklan", type: "EXPENSE", subtype: "OPERATING_EXPENSE", normalBalance: "DEBIT", parentCode: "6-0000", systemKey: "EXP_MARKETING" },
  { code: "6-1700", name: "Biaya Payment Gateway (MDR)", type: "EXPENSE", subtype: "OPERATING_EXPENSE", normalBalance: "DEBIT", parentCode: "6-0000", systemKey: "EXP_GATEWAY_FEES" },
  { code: "6-1800", name: "Beban Penyusutan", type: "EXPENSE", subtype: "OPERATING_EXPENSE", normalBalance: "DEBIT", parentCode: "6-0000", systemKey: "EXP_DEPRECIATION" },
  { code: "6-1900", name: "Perlengkapan Kantor & ATK", type: "EXPENSE", subtype: "OPERATING_EXPENSE", normalBalance: "DEBIT", parentCode: "6-0000", systemKey: "EXP_OFFICE_SUPPLIES" },
  { code: "6-2000", name: "Beban Piutang Tak Tertagih", type: "EXPENSE", subtype: "OPERATING_EXPENSE", normalBalance: "DEBIT", parentCode: "6-0000", systemKey: "EXP_BAD_DEBT" },
  { code: "6-2100", name: "Notifikasi WhatsApp & Email", type: "EXPENSE", subtype: "OPERATING_EXPENSE", normalBalance: "DEBIT", parentCode: "6-0000", systemKey: "EXP_MESSAGING" },
  { code: "6-2200", name: "Biaya Administrasi Bank", type: "EXPENSE", subtype: "OPERATING_EXPENSE", normalBalance: "DEBIT", parentCode: "6-0000", systemKey: "EXP_BANK_CHARGES" },
  { code: "6-9000", name: "Beban Operasional Lain-lain", type: "EXPENSE", subtype: "OTHER_EXPENSE", normalBalance: "DEBIT", parentCode: "6-0000", systemKey: "EXP_OTHER" },
];
