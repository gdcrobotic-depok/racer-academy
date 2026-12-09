"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createCashAccountAction, recordCashTransferAction, setCashAccountActiveAction } from "@/lib/actions/finance-ops.actions";
import { CASH_ACCOUNT_KINDS, CASH_ACCOUNT_KIND_LABEL } from "@/lib/constants/finance";
import { Button } from "@/components/ui/button";
import { Field, fieldA11y } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

type Option = { id: string; label: string };
type Errs = Record<string, string | undefined>;

function firstErrors(fieldErrors?: Record<string, string[] | undefined>): Errs {
  return Object.fromEntries(Object.entries(fieldErrors ?? {}).map(([k, v]) => [k, v?.[0]]));
}

const toInt = (s: string) => (s.trim() === "" ? 0 : Math.round(Number(s.replace(/[^\d-]/g, ""))));

// ── New cash / bank account ─────────────────────────────────────────────────────

export function CashAccountForm({ branches }: { branches: Option[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Errs>({});
  const [kind, setKind] = useState<string>("BANK");

  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        const input = {
          name: String(fd.get("name") ?? ""),
          kind,
          branchId: String(fd.get("branchId") ?? "") || undefined,
          bankName: String(fd.get("bankName") ?? ""),
          accountNumber: String(fd.get("accountNumber") ?? ""),
          accountHolder: String(fd.get("accountHolder") ?? ""),
        };
        startTransition(async () => {
          const result = await createCashAccountAction(input);
          if (!result.ok) {
            setErrors(firstErrors(result.error.fieldErrors));
            toast.error(result.error.message);
            return;
          }
          setErrors({});
          form.reset();
          toast.success(`Account ${result.data.code} created`);
          router.refresh();
        });
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type" htmlFor="ca-kind">
          <NativeSelect {...fieldA11y("ca-kind")} value={kind} onChange={(e) => setKind(e.target.value)}>
            {CASH_ACCOUNT_KINDS.filter((k) => k !== "GATEWAY").map((k) => (
              <option key={k} value={k}>
                {CASH_ACCOUNT_KIND_LABEL[k]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Branch" htmlFor="ca-branch" hint="Leave empty if shared">
          <NativeSelect {...fieldA11y("ca-branch")} name="branchId" defaultValue="">
            <option value="">All branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Field label="Account name" htmlFor="ca-name" error={errors.name}>
        <Input name="name" placeholder={kind === "BANK" ? "Bank BCA 123-456" : "Kas Kecil Depok"} {...fieldA11y("ca-name", errors.name)} />
      </Field>
      {kind === "BANK" ? (
        <div className="grid grid-cols-3 gap-3">
          <Field label="Bank" htmlFor="ca-bank">
            <Input name="bankName" placeholder="BCA" {...fieldA11y("ca-bank")} />
          </Field>
          <Field label="Account no." htmlFor="ca-no">
            <Input name="accountNumber" {...fieldA11y("ca-no")} />
          </Field>
          <Field label="Holder" htmlFor="ca-holder">
            <Input name="accountHolder" {...fieldA11y("ca-holder")} />
          </Field>
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">A new GL account is created under 1-1000 Aset Lancar ({kind === "BANK" ? "1-12xx" : "1-11xx"}).</p>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} Add account
        </Button>
      </div>
    </form>
  );
}

export function CashAccountToggle({ cashAccountId, active }: { cashAccountId: string; active: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await setCashAccountActiveAction({ cashAccountId, active: !active });
          if (!result.ok) toast.error(result.error.message);
          else router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" /> : null} {active ? "Deactivate" : "Activate"}
    </Button>
  );
}

// ── Transfer between accounts ───────────────────────────────────────────────────

export function CashTransferForm({ branches, accounts, today }: { branches: Option[]; accounts: Option[]; today: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Errs>({});

  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        const input = {
          branchId: String(fd.get("branchId") ?? ""),
          transferDate: String(fd.get("transferDate") ?? ""),
          fromAccountId: String(fd.get("fromAccountId") ?? ""),
          toAccountId: String(fd.get("toAccountId") ?? ""),
          amount: toInt(String(fd.get("amount") ?? "")),
          feeAmount: toInt(String(fd.get("feeAmount") ?? "")),
          reference: String(fd.get("reference") ?? ""),
          notes: String(fd.get("notes") ?? ""),
        };
        startTransition(async () => {
          const result = await recordCashTransferAction(input);
          if (!result.ok) {
            setErrors(firstErrors(result.error.fieldErrors));
            toast.error(result.error.message);
            return;
          }
          setErrors({});
          form.reset();
          toast.success(`Transfer ${result.data.number} posted`);
          router.refresh();
        });
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Branch" htmlFor="tr-branch" error={errors.branchId}>
          <NativeSelect name="branchId" defaultValue={branches.length === 1 ? branches[0].id : ""} {...fieldA11y("tr-branch", errors.branchId)}>
            <option value="">Choose…</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Date" htmlFor="tr-date" error={errors.transferDate}>
          <Input type="date" name="transferDate" defaultValue={today} {...fieldA11y("tr-date", errors.transferDate)} />
        </Field>
      </div>
      <Field label="From" htmlFor="tr-from" error={errors.fromAccountId}>
        <NativeSelect name="fromAccountId" defaultValue="" {...fieldA11y("tr-from", errors.fromAccountId)}>
          <option value="">Choose…</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="To" htmlFor="tr-to" error={errors.toAccountId}>
        <NativeSelect name="toAccountId" defaultValue="" {...fieldA11y("tr-to", errors.toAccountId)}>
          <option value="">Choose…</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount (Rp)" htmlFor="tr-amount" error={errors.amount}>
          <Input name="amount" inputMode="numeric" placeholder="1000000" {...fieldA11y("tr-amount", errors.amount)} />
        </Field>
        <Field label="Bank fee (Rp)" htmlFor="tr-fee" error={errors.feeAmount} hint="Charged on top, from the source">
          <Input name="feeAmount" inputMode="numeric" placeholder="0" {...fieldA11y("tr-fee", errors.feeAmount)} />
        </Field>
      </div>
      <Field label="Reference" htmlFor="tr-ref">
        <Input name="reference" placeholder="Top-up kas kecil" {...fieldA11y("tr-ref")} />
      </Field>
      <Field label="Notes" htmlFor="tr-notes">
        <Input name="notes" {...fieldA11y("tr-notes")} />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} Post transfer
        </Button>
      </div>
    </form>
  );
}
