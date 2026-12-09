"use client";

import { useTransition } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { inviteGuardianAction } from "@/lib/actions/student.actions";
import { Button } from "@/components/ui/button";

export function InviteGuardianButton({ guardianId, disabled }: { guardianId: string; disabled?: boolean }) {
  const [pending, startTransition] = useTransition();

  return (
    <Button
      variant="outline"
      size="sm"
      className="w-fit"
      disabled={disabled || pending}
      title={disabled ? "Add an email address first" : undefined}
      onClick={() =>
        startTransition(async () => {
          const result = await inviteGuardianAction({ guardianId });
          if (!result.ok) {
            toast.error(result.error.message);
            return;
          }
          toast.success(
            result.data.linkedExisting
              ? `Linked the existing account ${result.data.email}`
              : `Invitation sent to ${result.data.email}`,
          );
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" /> : <Send />} Invite to parent portal
    </Button>
  );
}
