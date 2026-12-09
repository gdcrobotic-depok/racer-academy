import type { TemplateVars } from "./types";

const PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g;

export class TemplateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TemplateError";
  }
}

/** Placeholder names in order of first appearance (WhatsApp template parameter order). */
export function placeholderNames(body: string): string[] {
  const names: string[] = [];
  for (const match of body.matchAll(PLACEHOLDER)) {
    const name = match[1]!;
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

/** Strict render: a missing variable is a bug, not something to send half-filled. */
export function renderTemplate(body: string, vars: TemplateVars): string {
  return body.replace(PLACEHOLDER, (_, name: string) => {
    const value = vars[name];
    if (value === undefined) throw new TemplateError(`Missing template variable "${name}"`);
    return value;
  });
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Plain-text email body → minimal safe HTML. */
export function textToHtml(text: string): string {
  return `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.6;color:#1f2937">${escapeHtml(text)
    .split("\n")
    .join("<br>")}</div>`;
}
