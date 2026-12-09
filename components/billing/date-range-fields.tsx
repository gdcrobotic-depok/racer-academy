import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";

/**
 * "Date from / to" inputs for GET filter forms (no client JS; the URL stays shareable).
 * Empty dates = no limit. `basis` adds a select for which date the range applies to.
 */
export function DateRangeFields({
  from,
  to,
  basis,
}: {
  from?: string;
  to?: string;
  basis?: { name: string; value: string; options: { value: string; label: string }[] };
}) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      {basis ? (
        <div className="grid gap-1.5">
          <Label htmlFor={basis.name}>Date</Label>
          <div className="w-36">
            <NativeSelect id={basis.name} name={basis.name} defaultValue={basis.value}>
              {basis.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
      ) : null}
      <div className="grid gap-1.5">
        <Label htmlFor="from">Date from</Label>
        <Input id="from" name="from" type="date" defaultValue={from} className="w-40" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="to">Date to</Label>
        <Input id="to" name="to" type="date" defaultValue={to} className="w-40" />
      </div>
    </div>
  );
}
