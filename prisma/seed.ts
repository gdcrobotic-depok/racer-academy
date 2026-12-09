import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "../lib/generated/prisma/client";
import { DEFAULT_TEMPLATES } from "../lib/services/notifications/templates";
import { chartOfAccounts } from "./seed-data/chart-of-accounts";
import { badges, curriculum } from "./seed-data/curriculum";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL }) });

async function seedChartOfAccounts() {
  // Parents first: entries are ordered so headers precede their children.
  const idByCode = new Map<string, string>();
  for (const a of chartOfAccounts) {
    const parentId = a.parentCode ? idByCode.get(a.parentCode) : undefined;
    if (a.parentCode && !parentId) throw new Error(`Parent ${a.parentCode} missing for ${a.code}`);
    const data = {
      name: a.name,
      type: a.type,
      subtype: a.subtype,
      normalBalance: a.normalBalance,
      cashFlowCategory: a.cashFlowCategory ?? null,
      isPostable: a.isPostable ?? true,
      systemKey: a.systemKey ?? null,
      parentId: parentId ?? null,
    };
    const row = await prisma.account.upsert({
      where: { code: a.code },
      update: data,
      create: { code: a.code, ...data },
      select: { id: true },
    });
    idByCode.set(a.code, row.id);
  }
  console.log(`✓ ${chartOfAccounts.length} accounts`);
}

async function seedFiscalPeriods(year: number) {
  for (let month = 1; month <= 12; month++) {
    await prisma.fiscalPeriod.upsert({
      where: { year_month: { year, month } },
      update: {},
      create: {
        year,
        month,
        startDate: new Date(Date.UTC(year, month - 1, 1)),
        endDate: new Date(Date.UTC(year, month, 0)),
      },
    });
  }
  console.log(`✓ fiscal periods ${year}`);
}

async function seedTemplates() {
  for (const t of DEFAULT_TEMPLATES) {
    await prisma.notificationTemplate.upsert({
      where: { event_channel_locale: { event: t.event, channel: t.channel, locale: t.locale } },
      update: {},
      create: {
        event: t.event,
        channel: t.channel,
        locale: t.locale,
        subject: t.subject,
        body: t.body,
        providerTemplateName: t.providerTemplateName,
      },
    });
  }
  console.log(`✓ ${DEFAULT_TEMPLATES.length} notification templates`);
}

async function seedCatalog() {
  const kitTypes = [
    { code: "LEGO-SPIKE-PRIME", name: "LEGO Education SPIKE Prime", manufacturer: "LEGO", unitCost: 6_500_000 },
    { code: "LEGO-SPIKE-ESS", name: "LEGO Education SPIKE Essential", manufacturer: "LEGO", unitCost: 4_200_000 },
    { code: "ARD-UNO-STARTER", name: "Arduino Uno Starter Kit", manufacturer: "Arduino", unitCost: 1_350_000 },
    { code: "TURTLEBOT3-BURGER", name: "TurtleBot3 Burger (ROS 2)", manufacturer: "ROBOTIS", unitCost: 9_800_000 },
  ];
  const kitIds = new Map<string, string>();
  for (const k of kitTypes) {
    const row = await prisma.kitType.upsert({ where: { code: k.code }, update: {}, create: k, select: { id: true } });
    kitIds.set(k.code, row.id);
  }

  const courses = [
    { code: "SCR-1", slug: "scratch-junior-robotics", name: "Scratch & Junior Robotics", track: "BLOCK_CODING", minAge: 5, maxAge: 8, kit: "LEGO-SPIKE-ESS",
      description: "Block coding dan robot LEGO pertama: urutan, perulangan, sensor." },
    { code: "PY-1", slug: "python-for-kids", name: "Python for Kids", track: "TEXT_CODING", minAge: 10, maxAge: 15, kit: undefined,
      description: "Dari game sederhana ke logika program: variabel, kondisi, fungsi." },
    { code: "ARD-1", slug: "arduino-electronics", name: "Arduino Electronics", track: "ELECTRONICS", minAge: 10, maxAge: 17, kit: "ARD-UNO-STARTER",
      description: "Rangkaian, sensor, dan aktuator — membuat perangkat pintar sendiri." },
    { code: "SPK-2", slug: "lego-spike-robotics", name: "LEGO SPIKE Robotics", track: "ROBOTICS", minAge: 8, maxAge: 12, kit: "LEGO-SPIKE-PRIME",
      description: "Merakit dan memprogram robot kompetisi: line follower, sumo, misi." },
    { code: "ROS-1", slug: "ros-autonomous-robots", name: "ROS 2 Autonomous Robots", track: "ROBOTICS", minAge: 14, maxAge: 17, kit: "TURTLEBOT3-BURGER",
      description: "Navigasi otonom, SLAM, dan Linux untuk calon engineer robotika." },
  ] as const;
  for (const c of courses) {
    const { kit, ...rest } = c;
    await prisma.course.upsert({
      where: { code: c.code },
      update: {},
      create: { ...rest, requiredKitTypeId: kit ? kitIds.get(kit) : null },
    });
  }
  console.log(`✓ ${kitTypes.length} kit types, ${courses.length} courses`);
}

async function seedCurriculum() {
  for (const c of curriculum) {
    const course = await prisma.course.findUnique({
      where: { code: c.courseCode },
      select: { id: true, _count: { select: { modules: true } } },
    });
    if (!course || course._count.modules > 0) continue; // never overwrite edited curricula

    let lessonCount = 0;
    for (const [mi, m] of c.modules.entries()) {
      await prisma.courseModule.create({
        data: {
          courseId: course.id,
          sortOrder: mi + 1,
          title: m.title,
          lessons: { create: m.lessons.map((title, li) => ({ sortOrder: li + 1, title })) },
        },
      });
      lessonCount += m.lessons.length;
    }
    await prisma.milestone.createMany({
      data: c.milestones.map((title, i) => ({ courseId: course.id, sortOrder: i + 1, title })),
    });
    await prisma.project.createMany({
      data: c.projects.map((p) => ({ courseId: course.id, title: p.title, brief: p.brief, skillCategory: p.skillCategory, maxScore: p.maxScore ?? 100 })),
    });
    await prisma.course.update({ where: { id: course.id }, data: { totalSessions: lessonCount } });
  }
  console.log(`✓ curriculum for ${curriculum.length} courses`);
}

async function seedBadges() {
  for (const b of badges) {
    // Badges without a `type` are manual-only (criteria NULL).
    const criteria = "type" in b.criteria ? (b.criteria as Prisma.InputJsonValue) : Prisma.DbNull;
    await prisma.badge.upsert({
      where: { code: b.code },
      update: {},
      create: { code: b.code, name: b.name, description: b.description, category: b.category, tier: b.tier, criteria },
    });
  }
  console.log(`✓ ${badges.length} badges`);
}

/** Monthly + 3-month term plan per course (term = 3 months at 10% off). Prices in IDR. */
async function seedBillingPlans() {
  const monthly: Record<string, number> = { "SCR-1": 450_000, "PY-1": 550_000, "ARD-1": 600_000, "SPK-2": 650_000, "ROS-1": 900_000 };
  let created = 0;
  for (const [courseCode, price] of Object.entries(monthly)) {
    const course = await prisma.course.findUnique({ where: { code: courseCode }, select: { id: true, name: true } });
    if (!course) continue;
    const plans = [
      { code: `${courseCode}-MONTHLY`, name: `${course.name} — bulanan`, cycle: "MONTHLY" as const, price, termMonths: null },
      { code: `${courseCode}-TERM3`, name: `${course.name} — paket 3 bulan`, cycle: "TERM" as const, price: Math.round(price * 3 * 0.9), termMonths: 3 },
    ];
    for (const p of plans) {
      await prisma.billingPlan.upsert({
        where: { code: p.code },
        update: {},
        create: { ...p, courseId: course.id, registrationFee: 250_000 },
      });
      created += 1;
    }
  }
  console.log(`✓ ${created} billing plans`);
}

async function seedDemoBranch() {
  const branch = await prisma.branch.upsert({
    where: { code: "BDG" },
    update: {},
    create: {
      code: "BDG",
      name: "Bandung Dago",
      city: "Bandung",
      address: "Jl. Ir. H. Juanda No. 100, Bandung",
      phone: "+6222000000",
      timezone: "Asia/Jakarta",
    },
    select: { id: true },
  });
  for (const name of ["Lab A", "Lab B"]) {
    await prisma.room.upsert({
      where: { branchId_name: { branchId: branch.id, name } },
      update: {},
      create: { branchId: branch.id, name, capacity: 8 },
    });
  }
  console.log("✓ demo branch BDG with 2 rooms");
}

async function main() {
  await seedChartOfAccounts();
  await seedFiscalPeriods(new Date().getUTCFullYear());
  await seedTemplates();
  await seedCatalog();
  await seedCurriculum();
  await seedBadges();
  await seedBillingPlans();
  await seedDemoBranch();
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
