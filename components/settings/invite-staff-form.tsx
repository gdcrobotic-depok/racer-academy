"use client";

import { useState, useTransition } from "react";
import { Loader2, Plus, Send, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { createUserAction, inviteStaffAction } from "@/lib/actions/settings.actions";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordField } from "./password-field";
import { RoleGrantFields, type GrantDraft } from "./role-grant-fields";

type Mode = "password" | "invite";

/**
 * Add a staff user. "password": the admin sets a password and the account works at once
 * (no email needed). "invite": Supabase emails a link to set a password.
 */
export function InviteStaffForm({ branches }: { branches: { id: string; name: string }[] }) {
  const firstBranch = branches[0]?.id ?? "";
  const [mode, setMode] = useState<Mode>("password");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [mustChange, setMustChange] = useState(true);
  const [grants, setGrants] = useState<GrantDraft[]>([{ role: "TEACHER", branchId: firstBranch }]);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const reset = () => {
    setEmail("");
    setFullName("");
    setPassword("");
    setMustChange(true);
    setGrants([{ role: "TEACHER", branchId: firstBranch }]);
    setErrors({});
  };

  const submit = () =>
    startTransition(async () => {
      const base = { email, fullName, grants: grants.map((g) => ({ role: g.role, branchId: g.branchId || undefined })) };
      const result = mode === "password" ? await createUserAction({ ...base, password, mustChangePassword: mustChange }) : await inviteStaffAction(base);
      if (!result.ok) {
        const fe = result.error.fieldErrors ?? {};
        setErrors({ email: fe.email?.[0], fullName: fe.fullName?.[0], grants: fe.grants?.[0], password: fe.password?.[0] });
        toast.error(result.error.message);
        return;
      }
      if (mode === "password") {
        setCreated({ email: email.toLowerCase(), password });
        toast.success(`Account created for ${email}`);
      } else {
        toast.success("existing" in result.data && result.data.existing ? "Existing account — roles granted" : `Invitation sent to ${email}`);
      }
      reset();
    });

  return (
    <div className="grid gap-4">
      {created ? (
        <div role="status" className="grid gap-1 rounded-md border border-success/50 bg-success/10 p-3 text-sm">
          <p className="font-medium">Account ready — give these sign-in details to the user privately:</p>
          <p>
            Email: <span className="font-mono">{created.email}</span>
          </p>
          <p>
            Password: <span className="font-mono select-all">{created.password}</span>
          </p>
          <p className="text-xs text-muted-foreground">This password isn&apos;t shown again.</p>
          <Button type="button" size="sm" variant="ghost" className="justify-self-start" onClick={() => setCreated(null)}>
            Done
          </Button>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-4 text-sm" role="radiogroup" aria-label="How to give access">
        <label className="flex items-center gap-2">
          <input type="radio" name="add-mode" className="accent-[var(--primary)]" checked={mode === "password"} onChange={() => setMode("password")} /> Set a
          password now
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="add-mode" className="accent-[var(--primary)]" checked={mode === "invite"} onChange={() => setMode("invite")} /> Email an
          invitation
        </label>
      </div>

      <Field label="Full name" htmlFor="invite-name" error={errors.fullName}>
        <Input id="invite-name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
      </Field>
      <Field label="Work email" htmlFor="invite-email" error={errors.email} hint={mode === "password" ? "Used to sign in" : undefined}>
        <Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>

      {mode === "password" ? (
        <>
          <Field label="Password" htmlFor="new-password" error={errors.password} hint="At least 10 characters with letters and digits — or press the wand to generate one">
            <PasswordField id="new-password" value={password} onChange={setPassword} invalid={Boolean(errors.password)} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} /> Ask
            them to choose their own password at first sign-in
          </label>
        </>
      ) : null}

      <div className="grid gap-2">
        <p className="text-sm font-medium">Roles</p>
        {grants.map((g, i) => (
          <div key={i} className="flex items-center gap-2">
            <RoleGrantFields
              idPrefix={`invite-${i}`}
              value={g}
              branches={branches}
              onChange={(v) => setGrants((list) => list.map((x, j) => (j === i ? v : x)))}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Remove role"
              disabled={grants.length === 1}
              onClick={() => setGrants((list) => list.filter((_, j) => j !== i))}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        {errors.grants ? <p className="text-sm text-destructive">{errors.grants}</p> : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-self-start"
          onClick={() => setGrants((list) => [...list, { role: "BRANCH_MANAGER", branchId: firstBranch }])}
        >
          <Plus /> Add role
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {mode === "password"
          ? "The account works immediately — no email is sent."
          : "They receive an email to set a password (Supabase sends only a few emails per hour)."}{" "}
        Teachers also need a teacher profile (Teachers tab) for scheduling and the kiosk.
      </p>
      <Button disabled={pending || !email || fullName.trim().length < 2 || (mode === "password" && password.length < 10)} onClick={submit}>
        {pending ? <Loader2 className="animate-spin" /> : mode === "password" ? <UserPlus /> : <Send />} {mode === "password" ? "Create user" : "Send invite"}
      </Button>
    </div>
  );
}
