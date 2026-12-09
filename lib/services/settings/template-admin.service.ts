import "server-only";
import type { Db } from "@/lib/db/prisma";
import { Errors } from "@/lib/utils/errors";
import type { TemplateInput } from "@/lib/validations/settings";
import { catalogEntries, findCatalogEntry, unknownVariables } from "@/lib/services/notifications/template-catalog";
import type { NotificationChannelValue, NotificationEventValue } from "@/lib/services/notifications/types";

/** Notification template overrides (SUPER_ADMIN; RLS notification_templates_admin). */

export async function listTemplates(db: Db) {
  const rows = await db.notificationTemplate.findMany({
    select: { event: true, channel: true, locale: true, isActive: true, updatedAt: true },
  });
  return catalogEntries().map((entry) => {
    const row = rows.find((r) => r.event === entry.event && r.channel === entry.channel && r.locale === entry.locale);
    return { ...entry, customised: Boolean(row), isActive: row?.isActive ?? true, updatedAt: row?.updatedAt ?? null };
  });
}

export async function getTemplate(db: Db, key: { event: string; channel: string; locale: string }) {
  const def = findCatalogEntry(key.event, key.channel, key.locale);
  if (!def) return null;
  const row = await db.notificationTemplate.findUnique({
    where: { event_channel_locale: { event: def.event, channel: def.channel, locale: def.locale } },
    select: { subject: true, body: true, providerTemplateName: true, isActive: true, updatedAt: true },
  });
  return { default: def, current: row };
}

export async function saveTemplate(db: Db, input: TemplateInput) {
  const def = findCatalogEntry(input.event, input.channel, input.locale);
  if (!def) throw Errors.notFound("Template");

  const unknown = [...unknownVariables(def.event, input.body), ...unknownVariables(def.event, input.subject ?? "")];
  if (unknown.length) {
    throw Errors.validation(`Unknown variable(s): ${[...new Set(unknown)].map((v) => `{{${v}}}`).join(", ")}`, {
      body: ["Use only the listed variables"],
    });
  }

  const data = {
    subject: input.channel === "EMAIL" ? input.subject ?? null : null,
    body: input.body,
    providerTemplateName: input.channel === "WHATSAPP" ? input.providerTemplateName || null : null,
    isActive: input.isActive,
  };
  await db.notificationTemplate.upsert({
    where: { event_channel_locale: { event: def.event, channel: def.channel, locale: def.locale } },
    update: data,
    create: { event: def.event as NotificationEventValue, channel: def.channel as NotificationChannelValue, locale: def.locale, ...data },
  });
}

/** Deleting the row makes the dispatcher fall back to the built-in default. */
export async function resetTemplate(db: Db, key: { event: string; channel: string; locale: string }) {
  const def = findCatalogEntry(key.event, key.channel, key.locale);
  if (!def) throw Errors.notFound("Template");
  await db.notificationTemplate.deleteMany({ where: { event: def.event, channel: def.channel, locale: def.locale } });
}
