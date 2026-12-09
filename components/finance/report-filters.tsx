import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";

/**
 * GET form for report filters (works without client JS; the URL is shareable).
 * Pass `asOf` for point-in-time reports, `from`/`to` for period reports.
 */
export function ReportFilters({
  branches,
  branch,
  from,
  to,
  asOf,
  extra,
}: {
  branches: { id: string; name: string }[];
  branch?: string;
  from?: string;
  to?: string;
  asOf?: string;
  extra?: React.ReactNode;
}) {
  return (
    <form className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
      {asOf !== undefined ? (
        <div className="grid gap-1.5">
          <Label htmlFor="to">As of</Label>
          <Input id="to" name="to" type="date" defaultValue={asOf} className="w-40" />
        </div>
      ) : (
        <>
          <div className="grid gap-1.5">
            <Label htmlFor="from">Date from</Label>
            <Input id="from" name="from" type="date" defaultValue={from} className="w-40" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="to">Date to</Label>
            <Input id="to" name="to" type="date" defaultValue={to} className="w-40" />
          </div>
        </>
      )}
      {branches.length > 1 ? (
        <div className="grid gap-1.5">
          <Label htmlFor="branch">Branch</Label>
          <div className="w-48">
            <NativeSelect id="branch" name="branch" defaultValue={branch ?? ""}>
              <option value="">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
      ) : null}
      {extra}
      <Button type="submit" variant="secondary">
        Apply
      </Button>
    </form>
  );
}
