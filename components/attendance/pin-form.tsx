"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { setTeacherPinAction } from "@/lib/actions/attendance.actions";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export function PinForm() {
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ pin?: string; confirm?: string }>({});
  const [pending, startTransition] = useTransition();

  const digits = (v: string) => v.replace(/\D/g, "").slice(0, 6);

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const result = await setTeacherPinAction({ pin, confirm });
          if (!result.ok) {
            setErrors({ pin: result.error.fieldErrors?.pin?.[0], confirm: result.error.fieldErrors?.confirm?.[0] });
            if (!result.error.fieldErrors) toast.error(result.error.message);
            return;
          }
          setErrors({});
          setPin("");
          setConfirm("");
          toast.success("Kiosk PIN saved");
        });
      }}
    >
      <Field label="New 6-digit PIN" htmlFor="pin" error={errors.pin}>
        <Input
          id="pin"
          type="password"
          inputMode="numeric"
          autoComplete="new-password"
          value={pin}
          onChange={(e) => setPin(digits(e.target.value))}
          className="tracking-[0.5em]"
        />
      </Field>
      <Field label="Repeat PIN" htmlFor="confirm" error={errors.confirm}>
        <Input
          id="confirm"
          type="password"
          inputMode="numeric"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(digits(e.target.value))}
          className="tracking-[0.5em]"
        />
      </Field>
      <Button type="submit" disabled={pending || pin.length !== 6}>
        {pending ? <Loader2 className="animate-spin" /> : null} Save PIN
      </Button>
    </form>
  );
}
