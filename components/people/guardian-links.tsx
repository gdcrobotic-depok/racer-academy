"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Loader2, Plus, Unlink } from "lucide-react";
import { toast } from "sonner";
import { linkGuardianAction, unlinkGuardianAction } from "@/lib/actions/people.actions";
import { GUARDIAN_RELATIONSHIP_LABEL, GUARDIAN_RELATIONSHIPS } from "@/lib/constants/operations";
import type { ActionResult } from "@/lib/utils/action-result";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { GuardianPicker, type PickedGuardian } from "./guardian-picker";

type Relationship = (typeof GUARDIAN_RELATIONSHIPS)[number];

export interface GuardianLinkRow {
  guardianId: string;
  fullName: string;
  phone: string;
  email: string | null;
  relationship: string;
  isPrimary: boolean;
  isBillingContact: boolean;
}

const asRelationship = (r: string): Relationship => ((GUARDIAN_RELATIONSHIPS as readonly string[]).includes(r) ? (r as Relationship) : "OTHER");

/** The student's parents: relationship, primary / billing contact, link another, unlink. */
export function GuardianLinks({ studentId, branchId, links }: { studentId: string; branchId: string; links: GuardianLinkRow[] }) {
  const [pending, startTransition] = useTransition();
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<PickedGuardian | null>(null);
  const [relationship, setRelationship] = useState<Relationship>("FATHER");

  const run = (fn: () => Promise<ActionResult>, success: string, after?: () => void) =>
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success(success);
      after?.();
    });

  const update = (l: GuardianLinkRow, patch: Partial<Pick<GuardianLinkRow, "relationship" | "isPrimary" | "isBillingContact">>) =>
    run(
      () =>
        linkGuardianAction({
          studentId,
          guardianId: l.guardianId,
          relationship: asRelationship(patch.relationship ?? l.relationship),
          isPrimary: patch.isPrimary ?? l.isPrimary,
          isBillingContact: patch.isBillingContact ?? l.isBillingContact,
        }),
      "Saved",
    );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Parents</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        <ul className="grid gap-2">
          {links.map((l) => (
            <li key={l.guardianId} className="grid gap-2 rounded-md border px-3 py-2 text-sm sm:grid-cols-[1fr_auto] sm:items-center">
              <div>
                <Link href={`/parents/${l.guardianId}`} className="font-medium hover:underline">
                  {l.fullName}
                </Link>
                {l.isPrimary ? <Badge className="ml-2">Primary</Badge> : null}
                {l.isBillingContact ? (
                  <Badge variant="outline" className="ml-1">
                    Billing
                  </Badge>
                ) : null}
                <p className="text-muted-foreground">
                  {l.phone}
                  {l.email ? ` · ${l.email}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-36">
                  <NativeSelect
                    aria-label={`Relationship of ${l.fullName}`}
                    value={asRelationship(l.relationship)}
                    disabled={pending}
                    onChange={(e) => update(l, { relationship: e.target.value })}
                  >
                    {GUARDIAN_RELATIONSHIPS.map((r) => (
                      <option key={r} value={r}>
                        {GUARDIAN_RELATIONSHIP_LABEL[r]}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                {!l.isPrimary ? (
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => update(l, { isPrimary: true })}>
                    Make primary
                  </Button>
                ) : null}
                {!l.isBillingContact ? (
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => update(l, { isBillingContact: true })}>
                    Make billing contact
                  </Button>
                ) : null}
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Unlink ${l.fullName}`}
                  title={links.length <= 1 ? "A student needs at least one parent" : "Unlink"}
                  disabled={pending || links.length <= 1}
                  onClick={() => {
                    if (!window.confirm(`Unlink ${l.fullName} from this student? The parent record is kept.`)) return;
                    run(() => unlinkGuardianAction({ studentId, guardianId: l.guardianId }), "Parent unlinked");
                  }}
                >
                  <Unlink />
                </Button>
              </div>
            </li>
          ))}
        </ul>

        {adding ? (
          <div className="grid gap-3 rounded-md border bg-muted/30 p-3">
            <GuardianPicker branchId={branchId} selected={picked} onSelect={setPicked} excludeIds={links.map((l) => l.guardianId)} />
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-40">
                <NativeSelect aria-label="Relationship" value={relationship} onChange={(e) => setRelationship(e.target.value as Relationship)}>
                  {GUARDIAN_RELATIONSHIPS.map((r) => (
                    <option key={r} value={r}>
                      {GUARDIAN_RELATIONSHIP_LABEL[r]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <Button
                size="sm"
                disabled={pending || !picked}
                onClick={() =>
                  run(
                    () => linkGuardianAction({ studentId, guardianId: picked!.id, relationship, isPrimary: false, isBillingContact: false }),
                    "Parent linked",
                    () => {
                      setAdding(false);
                      setPicked(null);
                    },
                  )
                }
              >
                {pending ? <Loader2 className="animate-spin" /> : null} Link parent
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Parent not registered yet?{" "}
              <Link href="/parents/new" className="text-primary hover:underline">
                Add a new parent
              </Link>{" "}
              first, then link them here.
            </p>
          </div>
        ) : (
          <Button size="sm" variant="outline" className="justify-self-start" onClick={() => setAdding(true)}>
            <Plus /> Link another parent
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
