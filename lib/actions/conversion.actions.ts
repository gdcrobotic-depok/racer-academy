"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, requireUser } from "@/lib/auth/guards";
import { withRLS } from "@/lib/db/with-rls";
import { scheduleLedgerSync } from "@/lib/services/accounting/ledger-sync.service";
import { convertLead } from "@/lib/services/crm/conversion.service";
import { getLeadBranchId } from "@/lib/services/crm/lead.service";
import { runAction, type ActionResult } from "@/lib/utils/action-result";
import { convertLeadSchema } from "@/lib/validations/conversion";

export async function convertLeadAction(
  input: unknown,
): Promise<ActionResult<{ studentId: string; studentCode: string; invoiceNumber: string | null }>> {
  return runAction(async () => {
    const user = await requireUser();
    const data = convertLeadSchema.parse(input);

    const result = await withRLS(user, async (tx) => {
      const branchId = await getLeadBranchId(tx, data.leadId);
      assertPermission(user, "crm:write", branchId);
      assertPermission(user, "students:write", branchId);
      if (data.planId) assertPermission(user, "billing:write", branchId);
      return convertLead(tx, data, user.id);
    });

    revalidatePath("/crm/pipeline");
    revalidatePath(`/crm/leads/${data.leadId}`);
    revalidatePath("/students");
    revalidatePath("/billing/invoices");
    if (result.invoiceNumber) scheduleLedgerSync();
    if (data.batchId) revalidatePath(`/classes/${data.batchId}`);
    return result;
  });
}
