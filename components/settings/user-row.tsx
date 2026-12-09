"use client";

import { useState, useTransition } from "react";
import { KeyRound, Loader2, Mail, Plus, X } from "lucide-react";
import { toast } from "sonner";
import {
  grantRoleAction,
  resetPasswordAction,
  revokeRoleAction,
  sendPasswordLinkAction,
  setUserActiveAction,
} from "@/lib/actions/settings.actions";
import type { AppRole } from "@/lib/auth/permissions";
import { ROLE_LABEL } from "@/lib/constants/settings";
import type { ActionResult } from "@/lib/utils/action-result";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PasswordField } from "./password-field";
import { RoleGrantFields, type GrantDraft } from "./role-grant-fields";

interface Props {
  isSelf: boolean;
  branches: { id: string; name: string; code: string }[];
  user: {
    id: string;
    fullName: string;
    email: string | null;
    isActive: boolean;
    teacherCode: string | null;
    lastLoginAt: string | null;
    roles: { id: string; role: AppRole; branchCode: string | null }[];
  };
}

const lastSeen = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });

export function UserRow({ user, branches, isSelf }: Props) {
  const [adding, setAdding] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [mustChange, setMustChange] = useState(true);
  const [grant, setGrant] = useState<GrantDraft>({ role: "TEACHER", branchId: branches[0]?.id ?? "" });
  const [pending, startTransition] = useTransition();

  const run = (fn: () => Promise<ActionResult<unknown>>, success: string, after?: () => void) =>
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) {
        toast.error(result.error.code === "CONFLICT" && result.error.message.includes("already exists") ? "They already have that role." : result.error.message);
        return;
      }
      toast.success(success);
      after?.();
    });

  return (
    <li className={`grid gap-2 px-4 py-3 ${user.isActive ? "" : "opacity-60"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="text-sm">
          <p className="font-medium">
            {user.fullName}
            {isSelf ? <span className="ml-2 text-xs text-muted-foreground">(you)</span> : null}
            {user.teacherCode ? <span className="ml-2 font-mono text-xs text-muted-foreground">{user.teacherCode}</span> : null}
          </p>
          <p className="text-muted-foreground">
            {user.email ?? "no email"}
            {user.lastLoginAt ? ` · last sign-in ${lastSeen.format(new Date(user.lastLoginAt))}` : ""}
          </p>
        </div>
        {!isSelf ? (
          <div className="flex flex-wrap gap-1">
            {user.isActive ? (
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => setResetting((v) => !v)}>
                <KeyRound /> Reset password
              </Button>
            ) : null}
            {user.isActive && user.email ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                title="Emails a link to set a password — use when the invite link expired or was already opened"
                onClick={() => {
                  if (!window.confirm(`Email ${user.email} a link to set their password?`)) return;
                  run(() => sendPasswordLinkAction({ userId: user.id }), `Password link sent to ${user.email}`);
                }}
              >
                <Mail /> Send password link
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                if (user.isActive && !window.confirm(`Deactivate ${user.fullName}? They will be signed out and blocked.`)) return;
                run(() => setUserActiveAction({ userId: user.id, active: !user.isActive }), user.isActive ? "User deactivated" : "User reactivated");
              }}
            >
              {user.isActive ? "Deactivate" : "Reactivate"}
            </Button>
          </div>
        ) : null}
      </div>

      {resetting ? (
        <div className="grid gap-2 rounded-md border bg-muted/30 p-3 sm:max-w-xl">
          <p className="text-sm font-medium">New password for {user.fullName}</p>
          <PasswordField id={`reset-${user.id}`} value={newPassword} onChange={setNewPassword} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} /> Ask them
            to choose their own password at next sign-in
          </label>
          <p className="text-xs text-muted-foreground">At least 10 characters with letters and digits. Give it to the user privately; it isn&apos;t shown again.</p>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={pending || newPassword.length < 10}
              onClick={() =>
                run(
                  () => resetPasswordAction({ userId: user.id, password: newPassword, mustChangePassword: mustChange }),
                  `Password changed for ${user.fullName}`,
                  () => {
                    setResetting(false);
                    setNewPassword("");
                  },
                )
              }
            >
              {pending ? <Loader2 className="animate-spin" /> : null} Set password
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setResetting(false);
                setNewPassword("");
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5">
        {user.roles.map((r) => (
          <Badge key={r.id} variant={r.role === "SUPER_ADMIN" ? "default" : "secondary"} className="gap-1 pr-1">
            {ROLE_LABEL[r.role]}
            {r.branchCode ? ` · ${r.branchCode}` : r.role === "PARENT" || r.role === "STUDENT" ? "" : " · all"}
            <button
              type="button"
              aria-label={`Remove ${ROLE_LABEL[r.role]}`}
              className="rounded-sm p-0.5 hover:bg-black/10"
              disabled={pending}
              onClick={() => {
                if (!window.confirm(`Remove ${ROLE_LABEL[r.role]}${r.branchCode ? ` (${r.branchCode})` : ""} from ${user.fullName}?`)) return;
                run(() => revokeRoleAction({ roleId: r.id }), "Role removed");
              }}
            >
              <X className="size-3" />
            </button>
          </Badge>
        ))}
        {user.isActive && !adding ? (
          <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => setAdding(true)}>
            <Plus /> Role
          </Button>
        ) : null}
      </div>

      {adding ? (
        <div className="flex flex-wrap items-center gap-2">
          <RoleGrantFields idPrefix={`grant-${user.id}`} value={grant} onChange={setGrant} branches={branches} />
          <Button
            size="sm"
            disabled={pending}
            onClick={() =>
              run(
                () => grantRoleAction({ userId: user.id, role: grant.role, branchId: grant.branchId || undefined }),
                "Role granted",
                () => setAdding(false),
              )
            }
          >
            {pending ? <Loader2 className="animate-spin" /> : null} Grant
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
            Cancel
          </Button>
        </div>
      ) : null}
    </li>
  );
}
