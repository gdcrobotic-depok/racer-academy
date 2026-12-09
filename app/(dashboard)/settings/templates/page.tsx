import { redirect } from "next/navigation";

/** Moved to WA Agent → Message templates. */
export default function OldTemplatesPage() {
  redirect("/inbox/templates");
}
