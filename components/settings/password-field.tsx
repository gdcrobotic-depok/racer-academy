"use client";

import { useState } from "react";
import { Copy, Eye, EyeOff, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { generatePassword } from "@/lib/utils/password";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Password input with show/hide, generate and copy — for passwords an admin hands over. */
export function PasswordField({
  id,
  value,
  onChange,
  invalid,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="flex gap-1">
      <Input
        id={id}
        type={visible ? "text" : "password"}
        autoComplete="new-password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={invalid || undefined}
        className="font-mono"
      />
      <Button type="button" variant="ghost" size="icon" aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible((v) => !v)}>
        {visible ? <EyeOff /> : <Eye />}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Generate a password"
        title="Generate a password"
        onClick={() => {
          onChange(generatePassword());
          setVisible(true);
        }}
      >
        <Wand2 />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Copy password"
        disabled={!value}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            toast.success("Password copied");
          } catch {
            toast.error("Copy not available — select the text instead");
          }
        }}
      >
        <Copy />
      </Button>
    </div>
  );
}
