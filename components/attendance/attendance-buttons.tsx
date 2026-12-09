"use client";

import { ATTENDANCE_LABEL, ATTENDANCE_STATUSES, type AttendanceStatusValue } from "@/lib/constants/operations";
import { cn } from "@/lib/utils/cn";

const ACTIVE_TONE: Record<AttendanceStatusValue, string> = {
  PRESENT: "border-success bg-success text-white",
  LATE: "border-warning bg-warning text-slate-900",
  ABSENT: "border-destructive bg-destructive text-white",
  EXCUSED: "border-muted-foreground bg-muted-foreground text-white",
};

/** Large tap targets for tablets — used by the session panel and the kiosk. */
export function AttendanceButtons({
  value,
  disabled,
  onChange,
  label,
}: {
  value: AttendanceStatusValue | null;
  disabled?: boolean;
  onChange: (status: AttendanceStatusValue) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-4 gap-1">
      {ATTENDANCE_STATUSES.map((s) => (
        <button
          key={s}
          type="button"
          role="radio"
          aria-checked={value === s}
          disabled={disabled}
          onClick={() => onChange(s)}
          className={cn(
            "min-h-10 rounded-md border px-2 text-xs font-medium transition-colors disabled:opacity-50",
            value === s ? ACTIVE_TONE[s] : "bg-background hover:bg-muted",
          )}
        >
          {ATTENDANCE_LABEL[s]}
        </button>
      ))}
    </div>
  );
}
