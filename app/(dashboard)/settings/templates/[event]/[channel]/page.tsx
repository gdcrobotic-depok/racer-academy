import { redirect } from "next/navigation";

/** Moved to WA Agent → Message templates. */
export default async function OldTemplateEditPage({ params }: { params: Promise<{ event: string; channel: string }> }) {
  const { event, channel } = await params;
  redirect(`/inbox/templates/${encodeURIComponent(event)}/${encodeURIComponent(channel)}`);
}
