"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Expand, Loader2 } from "lucide-react";
import { refreshSessionQrAction } from "@/lib/actions/attendance.actions";
import { Button } from "@/components/ui/button";

/** Rotates well inside the token's 3-minute validity, so a photo of the screen goes stale fast. */
const ROTATE_MS = 60_000;

export function SessionQr({ sessionId, title }: { sessionId: string; title: string }) {
  const [qr, setQr] = useState<{ svg: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const svg = qr?.svg;

  const load = useCallback(async () => {
    const result = await refreshSessionQrAction(sessionId);
    if (result.ok) {
      setQr({ svg: result.data.svg, url: result.data.url });
      setError(null);
    } else {
      setError(result.error.message);
    }
  }, [sessionId]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), ROTATE_MS);
    return () => clearInterval(id);
  }, [load]);

  return (
    <div ref={boxRef} className="grid place-items-center gap-3 rounded-xl border bg-white p-4 text-slate-900 [&:fullscreen]:content-center">
      <p className="text-center text-sm font-medium">{title}</p>
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : svg ? (
        // SVG generated server-side by the `qrcode` library from our own URL. The same URL
        // is exposed as a data attribute (what any QR scanner reads) for E2E tests.
        <div
          className="w-full max-w-72 [&_svg]:h-auto [&_svg]:w-full"
          data-checkin-url={qr?.url}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <Loader2 className="size-8 animate-spin text-slate-400" />
      )}
      <p className="text-center text-xs text-slate-500">Parents: scan with your phone camera and sign in to the RACER portal.</p>
      <Button
        variant="outline"
        size="sm"
        onClick={() => (document.fullscreenElement ? document.exitFullscreen() : boxRef.current?.requestFullscreen())}
      >
        <Expand /> Full screen
      </Button>
    </div>
  );
}
