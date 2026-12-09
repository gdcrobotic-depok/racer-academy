"use client";

import { ROLE_BRANCH_RULE, ROLE_LABEL, STAFF_ROLES, type StaffRoleValue } from "@/lib/constants/settings";
import { NativeSelect } from "@/components/ui/native-select";

export interface GrantDraft {
  role: StaffRoleValue;
  branchId: string;
}

/** Role + branch pair; the branch select follows the role's branch rule. */
export function RoleGrantFields({
  value,
  onChange,
  branches,
  idPrefix,
}: {
  value: GrantDraft;
  onChange: (v: GrantDraft) => void;
  branches: { id: string; name: string }[];
  idPrefix: string;
}) {
  const rule = ROLE_BRANCH_RULE[value.role];
  return (
    <div className="grid flex-1 grid-cols-2 gap-2">
      <NativeSelect
        aria-label="Role"
        id={`${idPrefix}-role`}
        value={value.role}
        onChange={(e) => {
          const role = e.target.value as StaffRoleValue;
          onChange({ role, branchId: ROLE_BRANCH_RULE[role] === "none" ? "" : value.branchId || branches[0]?.id || "" });
        }}
      >
        {STAFF_ROLES.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABEL[r]}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect
        aria-label="Branch"
        id={`${idPrefix}-branch`}
        value={value.branchId}
        disabled={rule === "none"}
        onChange={(e) => onChange({ ...value, branchId: e.target.value })}
      >
        {rule !== "required" ? <option value="">All branches</option> : null}
        {branches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
