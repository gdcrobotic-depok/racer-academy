import Link from "next/link";
import { Award, CalendarClock, CheckCircle2, Receipt, TrendingUp } from "lucide-react";
import { formatIDR, toRupiah } from "@/lib/utils/money";
import { outstandingOf } from "@/lib/services/billing/invoice-math";
import { InvoiceStatusBadge } from "@/components/billing/invoice-status-badge";
import { Button } from "@/components/ui/button";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { DAY_SHORT_ID, scheduleSummary } from "@/lib/constants/operations";
import { formatDateTime, formatShortDate } from "@/lib/utils/dates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Anak saya" };

export default async function PortalHomePage() {
  const user = await requirePagePermission("portal:access");

  // RLS limits every query below to the signed-in parent's children (or the student themself).
  const children = await withRLS(user, (tx) =>
    tx.student.findMany({
      where: { deletedAt: null, OR: [{ userId: user.id }, { guardians: { some: { guardian: { userId: user.id } } } }] },
      orderBy: { fullName: "asc" },
      select: {
        id: true,
        fullName: true,
        nickname: true,
        studentCode: true,
        branch: { select: { name: true, timezone: true } },
        enrollments: {
          where: { status: "ACTIVE" },
          select: {
            batch: {
              select: {
                id: true,
                name: true,
                course: { select: { id: true, name: true, modules: { select: { _count: { select: { lessons: true } } } } } },
                schedules: { select: { dayOfWeek: true, startMinute: true, endMinute: true } },
                sessions: {
                  where: { status: { in: ["SCHEDULED", "IN_PROGRESS"] }, endsAt: { gte: new Date() } },
                  orderBy: { startsAt: "asc" },
                  take: 1,
                  select: { startsAt: true, lesson: { select: { title: true } } },
                },
              },
            },
          },
        },
        attendance: { orderBy: { createdAt: "desc" }, take: 20, select: { status: true } },
        badges: {
          orderBy: { awardedAt: "desc" },
          take: 6,
          select: { id: true, awardedAt: true, badge: { select: { name: true } } },
        },
        lessonProgress: { where: { status: "COMPLETED" }, select: { lesson: { select: { module: { select: { courseId: true } } } } } },
        _count: { select: { badges: true } },
      },
    }),
  );

  if (children.length === 0) {
    return <p className="text-muted-foreground">Belum ada data anak yang terhubung dengan akun ini. Hubungi admin cabang RACER.</p>;
  }

  const invoices = await withRLS(user, (tx) =>
    tx.invoice.findMany({
      where: { status: { in: ["PENDING", "PARTIALLY_PAID", "OVERDUE", "PAID"] }, guardian: { userId: user.id } },
      orderBy: { issueDate: "desc" },
      take: 8,
      select: {
        id: true,
        number: true,
        status: true,
        total: true,
        amountPaid: true,
        creditedAmount: true,
        dueDate: true,
        publicToken: true,
        student: { select: { fullName: true } },
      },
    }),
  );
  const unpaid = invoices.filter((i) => i.status !== "PAID");

  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-bold tracking-tight">Halo!</h1>

      {invoices.length > 0 ? (
        <Card className={unpaid.some((i) => i.status === "OVERDUE") ? "border-destructive/40" : undefined}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Receipt className="size-5 text-primary" /> Tagihan
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {invoices.map((inv) => {
                const balance = outstandingOf(inv);
                return (
                  <li key={inv.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <p className="font-medium">{inv.number}</p>
                      <p className="text-xs text-muted-foreground">
                        {inv.student?.fullName ?? ""} · jatuh tempo {formatShortDate(inv.dueDate, "UTC")}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <InvoiceStatusBadge status={inv.status} locale="id" />
                      {inv.status === "PAID" ? (
                        <Button asChild size="sm" variant="ghost">
                          <a href={`/api/pay/${inv.publicToken}/pdf`} target="_blank" rel="noopener noreferrer">
                            Kuitansi
                          </a>
                        </Button>
                      ) : (
                        <Button asChild size="sm">
                          <Link href={`/pay/${inv.publicToken}`}>Bayar {formatIDR(balance)}</Link>
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      ) : null}
      {children.map((c) => {
        const tz = c.branch.timezone;
        const counted = c.attendance.filter((a) => a.status !== "EXCUSED");
        const attended = counted.filter((a) => a.status === "PRESENT" || a.status === "LATE").length;
        const rate = counted.length ? Math.round((attended / counted.length) * 100) : null;

        return (
          <Card key={c.id}>
            <CardHeader>
              <CardTitle className="text-xl">{c.nickname ?? c.fullName}</CardTitle>
              <p className="text-sm text-muted-foreground">
                {c.studentCode} · RACER {c.branch.name}
              </p>
            </CardHeader>
            <CardContent className="grid gap-5">
              <div className="grid grid-cols-3 gap-3 text-center">
                <Stat icon={<CheckCircle2 className="size-4" />} label="Kehadiran" value={rate === null ? "—" : `${rate}%`} />
                <Stat icon={<Award className="size-4" />} label="Badge" value={String(c._count.badges)} />
                <Stat icon={<TrendingUp className="size-4" />} label="Materi selesai" value={String(c.lessonProgress.length)} />
              </div>

              {c.enrollments.map(({ batch }) => {
                const totalLessons = batch.course.modules.reduce((n, m) => n + m._count.lessons, 0);
                const done = c.lessonProgress.filter((p) => p.lesson.module.courseId === batch.course.id).length;
                const next = batch.sessions[0];
                return (
                  <div key={batch.id} className="grid gap-2 rounded-lg border p-4 text-sm">
                    <p className="font-semibold">{batch.course.name}</p>
                    <p className="text-muted-foreground">{scheduleSummary(batch.schedules, DAY_SHORT_ID)}</p>
                    {next ? (
                      <p className="flex items-center gap-2">
                        <CalendarClock className="size-4 text-primary" />
                        Kelas berikutnya: {formatDateTime(next.startsAt, tz)}
                        {next.lesson ? ` · ${next.lesson.title}` : ""}
                      </p>
                    ) : null}
                    {totalLessons > 0 ? (
                      <div className="h-2 overflow-hidden rounded-full bg-muted" aria-label="Progres materi">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (done / totalLessons) * 100)}%` }} />
                      </div>
                    ) : null}
                  </div>
                );
              })}

              {c.badges.length > 0 ? (
                <div className="grid gap-2">
                  <p className="text-sm font-medium">Badge terbaru</p>
                  <ul className="flex flex-wrap gap-2">
                    {c.badges.map((b) => (
                      <li key={b.id} className="flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs text-accent-foreground">
                        <Award className="size-3.5" /> {b.badge.name} · {formatShortDate(b.awardedAt, tz)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="grid gap-1 rounded-lg bg-muted/50 p-3">
      <span className="mx-auto text-muted-foreground">{icon}</span>
      <span className="text-xl font-bold tabular-nums">{value}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  );
}
