import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guards";
import { getCheckInContext } from "@/lib/services/operations/attendance.service";
import { AppError } from "@/lib/utils/errors";
import { CheckInCard } from "@/components/attendance/check-in-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Absensi", robots: { index: false } };

export default async function CheckInPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const user = await requirePageUser();
  const { t } = await searchParams;

  let context: Awaited<ReturnType<typeof getCheckInContext>> | null = null;
  let problem: string | null = null;
  if (!t) {
    problem = "Kode QR tidak valid. Pindai ulang QR di kelas.";
  } else {
    try {
      context = await getCheckInContext(t, user.id);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      problem = error.message;
    }
  }

  if (!context) {
    return (
      <Card className="mx-auto max-w-md">
        <CardHeader>
          <CardTitle>Absensi tidak dapat diproses</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">{problem}</CardContent>
      </Card>
    );
  }

  return <CheckInCard token={t!} context={context} />;
}
