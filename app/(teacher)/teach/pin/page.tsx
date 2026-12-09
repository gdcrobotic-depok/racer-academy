import { requirePagePermission } from "@/lib/auth/guards";
import { hasTeacherPin } from "@/lib/services/operations/teacher-pin.service";
import { PinForm } from "@/components/attendance/pin-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Kiosk PIN" };

export default async function PinPage() {
  const user = await requirePagePermission("teach:access");
  if (!user.teacherId) return <p className="text-muted-foreground">Only teachers have a kiosk PIN.</p>;
  const hasPin = await hasTeacherPin(user.teacherId);

  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle>{hasPin ? "Change kiosk PIN" : "Set kiosk PIN"}</CardTitle>
        <CardDescription>
          Unlocks the attendance kiosk on the lab tablet together with your employee code. Five wrong tries lock it for 15 minutes.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <PinForm />
      </CardContent>
    </Card>
  );
}
