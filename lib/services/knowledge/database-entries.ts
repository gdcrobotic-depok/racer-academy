/**
 * Builds knowledge entries from Racer Academy data (pure: the loader in sync.service.ts
 * reads the rows). Only facts a parent may be told: branches, programs, price plans and
 * how the free trial works. Never personal data.
 */

export interface DbBranch {
  id: string;
  code: string;
  name: string;
  address: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
}
export interface DbPlan {
  name: string;
  cycle: "MONTHLY" | "TERM" | "PACKAGE" | "ONE_TIME";
  price: string; // decimal as text
  sessionsIncluded: number | null;
  termMonths: number | null;
  registrationFee: string;
  branchCode: string | null; // null = every branch
}
export interface DbCourse {
  code: string;
  name: string;
  description: string | null;
  track: string;
  level: number;
  minAge: number;
  maxAge: number;
  sessionDurationMinutes: number;
  totalSessions: number | null;
  isTrialAvailable: boolean;
  kitName: string | null;
  modules: string[];
  plans: DbPlan[];
}
export interface DbSnapshot {
  branches: DbBranch[];
  courses: DbCourse[];
  /** Public free-trial booking page, e.g. https://app.racerrobotic.id/free-trial */
  freeTrialUrl: string;
}

export interface SyncedEntry {
  sourceRef: string;
  title: string;
  content: string;
  branchId: string | null;
  sourceUrl: string | null;
}

const TRACK_LABEL: Record<string, string> = {
  BLOCK_CODING: "Coding blok (Scratch / ScratchJr / LEGO Spike)",
  TEXT_CODING: "Coding teks (Python / JavaScript)",
  ELECTRONICS: "Elektronika (Arduino / micro:bit)",
  ROBOTICS: "Robotik",
};
const CYCLE_LABEL: Record<DbPlan["cycle"], string> = {
  MONTHLY: "per bulan",
  TERM: "per term",
  PACKAGE: "paket",
  ONE_TIME: "sekali bayar",
};

export const rupiah = (value: string | number) =>
  `Rp${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(Math.round(Number(value)))}`;

function planLine(p: DbPlan): string {
  const bits = [`${p.name}: ${rupiah(p.price)} ${CYCLE_LABEL[p.cycle]}`];
  if (p.sessionsIncluded) bits.push(`${p.sessionsIncluded} pertemuan`);
  if (p.cycle === "TERM" && p.termMonths) bits.push(`${p.termMonths} bulan`);
  if (Number(p.registrationFee) > 0) bits.push(`biaya pendaftaran ${rupiah(p.registrationFee)}`);
  bits.push(p.branchCode ? `khusus cabang ${p.branchCode}` : "semua cabang");
  return `- ${bits.join(", ")}`;
}

export function buildDatabaseEntries(db: DbSnapshot): SyncedEntry[] {
  const entries: SyncedEntry[] = [];

  if (db.branches.length) {
    entries.push({
      sourceRef: "branches:list",
      title: "Daftar cabang / lokasi RACER Robotic",
      content: db.branches
        .map((b) => `- ${b.name} (kode ${b.code})${b.address ? `: ${b.address}` : ""}${b.city ? `, ${b.city}` : ""}${b.phone ? `. Telp ${b.phone}` : ""}`)
        .join("\n"),
      branchId: null,
      sourceUrl: null,
    });
  }
  for (const b of db.branches) {
    const lines = [
      `Cabang: ${b.name} (kode ${b.code})`,
      b.address ? `Alamat: ${b.address}` : null,
      b.city ? `Kota: ${b.city}` : null,
      b.phone ? `Telepon / WhatsApp cabang: ${b.phone}` : null,
      b.email ? `Email: ${b.email}` : null,
    ].filter(Boolean);
    entries.push({
      sourceRef: `branch:${b.code}`,
      title: `Lokasi dan kontak cabang ${b.name}`,
      content: lines.join("\n"),
      branchId: b.id,
      sourceUrl: null,
    });
  }

  if (db.courses.length) {
    const byAge = [...db.courses].sort((a, b) => a.minAge - b.minAge || a.level - b.level);
    entries.push({
      sourceRef: "programs:by-age",
      title: "Program kelas yang cocok menurut usia anak",
      content: byAge
        .map((c) => `- Usia ${c.minAge}–${c.maxAge} tahun: ${c.name} (${c.code}), ${TRACK_LABEL[c.track] ?? c.track}, level ${c.level}`)
        .join("\n"),
      branchId: null,
      sourceUrl: null,
    });
  }

  for (const c of db.courses) {
    const lines = [
      `Program: ${c.name} (kode ${c.code})`,
      `Bidang: ${TRACK_LABEL[c.track] ?? c.track}, level ${c.level}`,
      `Usia: ${c.minAge}–${c.maxAge} tahun`,
      `Durasi per pertemuan: ${c.sessionDurationMinutes} menit${c.totalSessions ? `, total ${c.totalSessions} pertemuan` : ""}`,
      c.kitName ? `Kit yang dipakai: ${c.kitName}` : null,
      `Free trial: ${c.isTrialAvailable ? "tersedia" : "tidak tersedia untuk program ini"}`,
      c.description?.trim() ? `Deskripsi: ${c.description.trim()}` : null,
      c.modules.length ? `Materi (modul):\n${c.modules.map((m, i) => `${i + 1}. ${m}`).join("\n")}` : null,
      c.plans.length
        ? `Biaya:\n${c.plans.map(planLine).join("\n")}`
        : "Biaya: belum ada paket harga aktif di sistem (staff akan menginformasikan).",
    ].filter(Boolean);
    entries.push({
      sourceRef: `course:${c.code}`,
      title: `Program ${c.name}: usia, materi dan biaya`,
      content: lines.join("\n"),
      branchId: null,
      sourceUrl: null,
    });
  }

  const trialCourses = db.courses.filter((c) => c.isTrialAvailable);
  entries.push({
    sourceRef: "trial:how",
    title: "Kelas percobaan gratis (free trial): cara daftar",
    content: [
      trialCourses.length
        ? `Free trial tersedia untuk: ${trialCourses.map((c) => `${c.name} (usia ${c.minAge}–${c.maxAge})`).join("; ")}.`
        : "Saat ini belum ada program dengan free trial aktif.",
      `Orang tua bisa memilih jadwal trial sendiri di ${db.freeTrialUrl}, atau minta dijadwalkan lewat WhatsApp: sebutkan nama orang tua, nama dan usia anak, dan cabang yang diinginkan.`,
      "Jadwal trial mengikuti slot yang masih tersedia di cabang; setelah dijadwalkan, orang tua mendapat konfirmasi lewat WhatsApp.",
    ].join("\n"),
    branchId: null,
    sourceUrl: db.freeTrialUrl,
  });

  return entries;
}
