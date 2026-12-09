import { cn } from "@/lib/utils/cn";

/**
 * RACER Robotic Indonesia emblem (public/brand/racer-logo.webp, 512 px, white background).
 * Plain <img>: a small static file, so no image-optimiser round trip is needed.
 */
export function BrandLogo({ className, priority }: { className?: string; priority?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/racer-logo.webp"
      alt="RACER Robotic Indonesia"
      width={512}
      height={512}
      decoding="async"
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"}
      className={cn("size-8 shrink-0 rounded-full bg-white object-contain", className)}
    />
  );
}
