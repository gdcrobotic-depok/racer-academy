"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { markInboxReadAction } from "@/lib/actions/inbox.actions";

/**
 * Marks the open conversation read and refreshes the page every 30 s while the tab
 * is visible, so replies synced by the cron show up without a manual reload.
 */
export function InboxLive({ phone, unread }: { phone?: string; unread: number }) {
  const router = useRouter();

  useEffect(() => {
    if (phone && unread > 0) void markInboxReadAction({ phone });
  }, [phone, unread]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 30_000);
    return () => clearInterval(timer);
  }, [router]);

  return null;
}
