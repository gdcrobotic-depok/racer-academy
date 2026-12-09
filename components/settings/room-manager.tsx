"use client";

import { useState, useTransition } from "react";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { saveRoomAction } from "@/lib/actions/settings.actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface Room {
  id: string;
  branchId: string;
  branchCode: string;
  name: string;
  capacity: number;
  isActive: boolean;
  upcoming: number;
}

export function RoomManager({ rooms, branches }: { rooms: Room[]; branches: { id: string; name: string; code: string }[] }) {
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState({ branchId: branches[0]?.id ?? "", name: "", capacity: "8" });
  const [edits, setEdits] = useState<Record<string, { name: string; capacity: string; isActive: boolean }>>({});

  const save = (payload: Record<string, unknown>, success: string, after?: () => void) =>
    startTransition(async () => {
      const result = await saveRoomAction(payload);
      if (!result.ok) {
        toast.error(Object.values(result.error.fieldErrors ?? {}).find((m) => m?.[0])?.[0] ?? (result.error.code === "CONFLICT" ? result.error.message || "Room name already used" : result.error.message));
        return;
      }
      toast.success(success);
      after?.();
    });

  return (
    <Card className="max-w-3xl py-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Branch</TableHead>
            <TableHead>Room</TableHead>
            <TableHead className="w-28">Capacity</TableHead>
            <TableHead>Status</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rooms.map((r) => {
            const e = edits[r.id] ?? { name: r.name, capacity: String(r.capacity), isActive: r.isActive };
            const dirty = e.name !== r.name || e.capacity !== String(r.capacity) || e.isActive !== r.isActive;
            const set = (patch: Partial<typeof e>) => setEdits((s) => ({ ...s, [r.id]: { ...e, ...patch } }));
            return (
              <TableRow key={r.id} className={r.isActive ? "" : "opacity-60"}>
                <TableCell className="font-mono text-xs">{r.branchCode}</TableCell>
                <TableCell>
                  <Input value={e.name} onChange={(ev) => set({ name: ev.target.value })} aria-label="Room name" className="h-8" />
                  {r.upcoming ? <span className="text-xs text-muted-foreground">{r.upcoming} upcoming sessions</span> : null}
                </TableCell>
                <TableCell>
                  <Input type="number" min={1} max={60} value={e.capacity} onChange={(ev) => set({ capacity: ev.target.value })} aria-label="Capacity" className="h-8" />
                </TableCell>
                <TableCell>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={e.isActive} onChange={(ev) => set({ isActive: ev.target.checked })} />
                    {e.isActive ? <Badge variant="success">Active</Badge> : <Badge variant="outline">Inactive</Badge>}
                  </label>
                </TableCell>
                <TableCell>
                  {dirty ? (
                    <Button
                      size="sm"
                      disabled={pending}
                      onClick={() =>
                        save({ roomId: r.id, branchId: r.branchId, name: e.name, capacity: Number(e.capacity), isActive: e.isActive }, "Room saved", () =>
                          setEdits((s) => {
                            const { [r.id]: _, ...rest } = s;
                            return rest;
                          }),
                        )
                      }
                    >
                      Save
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            );
          })}
          <TableRow className="bg-muted/30">
            <TableCell>
              <NativeSelect value={draft.branchId} onChange={(e) => setDraft((d) => ({ ...d, branchId: e.target.value }))} aria-label="Branch" className="h-8">
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code}
                  </option>
                ))}
              </NativeSelect>
            </TableCell>
            <TableCell>
              <Input placeholder="New room, e.g. Lab C" value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} aria-label="New room name" className="h-8" />
            </TableCell>
            <TableCell>
              <Input type="number" min={1} max={60} value={draft.capacity} onChange={(e) => setDraft((d) => ({ ...d, capacity: e.target.value }))} aria-label="New room capacity" className="h-8" />
            </TableCell>
            <TableCell />
            <TableCell>
              <Button
                size="sm"
                disabled={pending || !draft.name.trim() || !draft.branchId}
                onClick={() =>
                  save({ branchId: draft.branchId, name: draft.name, capacity: Number(draft.capacity), isActive: true }, "Room added", () =>
                    setDraft((d) => ({ ...d, name: "" })),
                  )
                }
              >
                {pending ? <Loader2 className="animate-spin" /> : <Plus />} Add
              </Button>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Card>
  );
}
