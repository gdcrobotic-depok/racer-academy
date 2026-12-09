import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/lib/auth/session";
import { withRLS } from "@/lib/db/with-rls";
import { P_AND_L_VIEWS, type PnlView } from "@/lib/constants/finance";
import { pnlToPdf, pnlToXlsx } from "@/lib/pdf/pnl-export";
import { financeBranches, reportContext } from "@/lib/services/accounting/finance-page";
import { buildPnlView } from "@/lib/services/accounting/pnl.service";
import { AppError } from "@/lib/utils/errors";

export const dynamic = "force-dynamic";

/** GET ?format=xlsx|pdf&view=…&from=…&to=…&year=…&branch=… — same parameters as the P&L page. */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user.roles, "finance:read")) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const sp = request.nextUrl.searchParams;
  const format = sp.get("format") === "pdf" ? "pdf" : "xlsx";
  const view = (P_AND_L_VIEWS as readonly string[]).includes(sp.get("view") ?? "") ? (sp.get("view") as PnlView) : "single";

  let ctx: ReturnType<typeof reportContext>;
  try {
    ctx = reportContext(user, Object.fromEntries(sp));
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    throw error;
  }
  const year = Number(sp.get("year")) || Number(ctx.to.slice(0, 4));

  const { result, branches } = await withRLS(user, async (tx) => {
    const branches = await financeBranches(tx, user);
    const scoped = ctx.branchIds ? branches.filter((b) => ctx.branchIds!.includes(b.id)) : branches;
    const result = await buildPnlView(tx, { view, from: ctx.from, to: ctx.to, year, branchIds: ctx.branchIds, branches: scoped });
    return { result, branches: scoped };
  });
  const branchLabel = ctx.branch ? (branches.find((b) => b.id === ctx.branch)?.name ?? "1 branch") : "All branches";
  const payload = { ...result, branchLabel };
  const name = `profit-loss_${view}_${view === "monthly" ? year : `${ctx.from}_${ctx.to}`}`;

  if (format === "pdf") {
    return new Response(pnlToPdf(payload), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}.pdf"`, "Cache-Control": "private, no-store" },
    });
  }
  return new Response(await pnlToXlsx(payload), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}
