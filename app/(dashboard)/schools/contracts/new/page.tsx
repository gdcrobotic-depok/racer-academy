import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { courseOptions, openDealOptions, schoolOptions, scopeIds, teacherOptions, todayKey } from "@/lib/services/schools/school-page";
import { addMonths } from "@/lib/services/schools/school-math";
import { addDaysToKey } from "@/lib/utils/dates";
import { PageHeader } from "@/components/layout/page-header";
import { ContractForm } from "@/components/schools/contract-form";
import { Card, CardContent } from "@/components/ui/card";

export const metadata = { title: "New school contract" };

export default async function NewContractPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission("schools:write");
  const raw = await searchParams;
  const ids = scopeIds(user, "schools:write");
  const [schools, deals, courses, teachers] = await withRLS(user, async (tx) => [
    await schoolOptions(tx, ids),
    await openDealOptions(tx, ids),
    await courseOptions(tx),
    await teacherOptions(tx, ids),
  ] as const);
  const schoolId = typeof raw.school === "string" && schools.some((s) => s.id === raw.school) ? raw.school : "";
  const deal = deals.find((d) => d.schoolId === schoolId);
  const today = todayKey();
  const start = addMonths(today, 1);
  const year = Number(start.slice(0, 4));
  const academicYear = Number(start.slice(5, 7)) >= 7 ? `${year}/${year + 1}` : `${year - 1}/${year}`;

  return (
    <>
      <Link href="/schools/contracts" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Contracts
      </Link>
      <PageHeader title="New school contract" description="Draft the programme terms. Once the school signs, activate it to create the class and its sessions." />
      <Card>
        <CardContent>
          {schools.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Add the school first under{" "}
              <Link href="/schools/list" className="text-primary hover:underline">
                Schools
              </Link>
              .
            </p>
          ) : (
            <ContractForm
              schools={schools}
              deals={deals}
              courses={courses}
              teachers={teachers}
              initial={{
                schoolId,
                dealId: deal?.id ?? "",
                courseId: "",
                teacherId: "",
                title: "Ekstrakurikuler Robotik & Coding",
                academicYear,
                termLabel: "Semester",
                startDate: start,
                endDate: addDaysToKey(addMonths(start, 6), -1),
                pricingModel: "PER_STUDENT_MONTHLY",
                pricePerStudent: 0,
                minBilledStudents: 0,
                flatFee: 0,
                installments: 2,
                taxPercent: 0,
                paymentTermDays: 14,
                maxStudents: 25,
                weeklySchedule: [{ dayOfWeek: 5, startTime: "13:30", endTime: "15:00" }],
                location: "",
                notes: "",
              }}
            />
          )}
        </CardContent>
      </Card>
    </>
  );
}
