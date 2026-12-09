"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/utils/action-result";

export type FieldErrors = Record<string, string | undefined>;

/** Runs a server action with toast feedback, field errors and a router refresh. */
export function useRunner() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<FieldErrors>({});

  function run<T>(fn: () => Promise<ActionResult<T>>, opts: { success?: string | ((data: T) => string); onOk?: (data: T) => void; refresh?: boolean } = {}) {
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) {
        setErrors(Object.fromEntries(Object.entries(result.error.fieldErrors ?? {}).map(([k, v]) => [k, v?.[0]])));
        toast.error(result.error.message);
        return;
      }
      setErrors({});
      const msg = typeof opts.success === "function" ? opts.success(result.data) : opts.success;
      if (msg) toast.success(msg);
      opts.onOk?.(result.data);
      if (opts.refresh !== false) router.refresh();
    });
  }
  return { pending, errors, run, router };
}

export const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
export const int = (fd: FormData, k: string) => {
  const v = str(fd, k).replace(/[^\d-]/g, "");
  return v === "" ? undefined : Number(v);
};
export const rupiah = (fd: FormData, k: string) => int(fd, k) ?? 0;
