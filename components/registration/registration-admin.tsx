"use client";

import { useState, useTransition } from "react";
import { Ban, Check, Loader2, Save, X } from "lucide-react";
import { toast } from "sonner";
import {
  cancelRegistrationAction,
  reviewTransferProofAction,
  saveRegistrationSettingsAction,
} from "@/lib/actions/registration.actions";
import type { ActionResult } from "@/lib/utils/action-result";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

function useRun() {
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<ActionResult>, success: string, after?: () => void) =>
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) {
        toast.error(Object.values(result.error.fieldErrors ?? {}).find((m) => m?.[0])?.[0] ?? result.error.message);
        return;
      }
      toast.success(success);
      after?.();
    });
  return { pending, run };
}

export function ProofReviewButtons({ proofId }: { proofId: string }) {
  const { pending, run } = useRun();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");

  if (rejecting) {
    return (
      <div className="grid gap-2">
        <Input
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Reason shown to the parent, e.g. nominal kurang"
          aria-label="Rejection reason"
        />
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="destructive"
            disabled={pending}
            onClick={() => run(() => reviewTransferProofAction({ proofId, decision: "reject", reason }), "Proof rejected")}
          >
            {pending ? <Loader2 className="animate-spin" /> : <X />} Reject
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setRejecting(false)}>
            Back
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size="sm"
        disabled={pending}
        onClick={() => {
          if (!confirm("Confirm the money is in the RACER account? This records the payment and activates the student.")) return;
          run(() => reviewTransferProofAction({ proofId, decision: "approve" }), "Payment recorded — registration paid");
        }}
      >
        {pending ? <Loader2 className="animate-spin" /> : <Check />} Approve &amp; record payment
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => setRejecting(true)}>
        <X /> Reject
      </Button>
    </div>
  );
}

export function CancelRegistrationCard({ registrationId }: { registrationId: string }) {
  const { pending, run } = useRun();
  const [reason, setReason] = useState("");
  return (
    <Card>
      <CardHeader>
        <CardTitle>Cancel registration</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <p className="text-muted-foreground">Voids the unpaid invoice and frees the seat (the enrolment is withdrawn).</p>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" aria-label="Cancel reason" />
        <Button
          variant="destructive"
          size="sm"
          className="justify-self-start"
          disabled={pending}
          onClick={() => {
            if (!confirm("Cancel this registration?")) return;
            run(() => cancelRegistrationAction({ registrationId, reason }), "Registration cancelled");
          }}
        >
          {pending ? <Loader2 className="animate-spin" /> : <Ban />} Cancel registration
        </Button>
      </CardContent>
    </Card>
  );
}

export function TransferAccountForm({
  initial,
}: {
  initial: { bankName: string; accountNumber: string; accountName: string };
}) {
  const { pending, run } = useRun();
  const [values, setValues] = useState(initial);
  const set = (k: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [k]: e.target.value }));
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1.4fr_auto] sm:items-end">
      <Field label="Bank" htmlFor="bankName">
        <Input id="bankName" value={values.bankName} onChange={set("bankName")} placeholder="BCA" maxLength={50} />
      </Field>
      <Field label="Account number" htmlFor="accountNumber">
        <Input id="accountNumber" value={values.accountNumber} onChange={set("accountNumber")} inputMode="numeric" maxLength={40} />
      </Field>
      <Field label="Account holder" htmlFor="accountName">
        <Input id="accountName" value={values.accountName} onChange={set("accountName")} maxLength={100} />
      </Field>
      <Button disabled={pending} onClick={() => run(() => saveRegistrationSettingsAction(values), "Transfer account saved")}>
        {pending ? <Loader2 className="animate-spin" /> : <Save />} Save
      </Button>
    </div>
  );
}
