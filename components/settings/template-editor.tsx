"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { resetTemplateAction, saveTemplateAction } from "@/lib/actions/settings.actions";
import { WHATSAPP_BODY_MAX } from "@/lib/constants/settings";
import { placeholderNames, renderTemplate } from "@/lib/services/notifications/render-template";
import { SAMPLE_VARS } from "@/lib/services/notifications/template-catalog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface Values {
  subject: string;
  body: string;
  providerTemplateName: string;
  isActive: boolean;
}

interface Props {
  event: string;
  channel: "WHATSAPP" | "EMAIL";
  variables: string[];
  customised: boolean;
  defaults: Omit<Values, "isActive">;
  initial: Values;
}

export function TemplateEditor({ event, channel, variables, customised, defaults, initial }: Props) {
  const router = useRouter();
  const [values, setValues] = useState<Values>(initial);
  const [pending, startTransition] = useTransition();
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const isWhatsApp = channel === "WHATSAPP";

  const unknown = useMemo(() => {
    const allowed = new Set(variables);
    return [...new Set([...placeholderNames(values.body), ...placeholderNames(values.subject)])].filter((v) => !allowed.has(v));
  }, [values.body, values.subject, variables]);

  const preview = useMemo(() => {
    try {
      return { body: renderTemplate(values.body, SAMPLE_VARS), subject: values.subject ? renderTemplate(values.subject, SAMPLE_VARS) : "" };
    } catch {
      return null;
    }
  }, [values.body, values.subject]);

  // WhatsApp sends parameters by position, so the variable order must match the approved template.
  const order = placeholderNames(values.body);
  const defaultOrder = placeholderNames(defaults.body);
  const orderChanged = isWhatsApp && order.join(",") !== defaultOrder.join(",");

  const insert = (name: string) => {
    const el = bodyRef.current;
    const token = `{{${name}}}`;
    if (!el) return setValues((v) => ({ ...v, body: v.body + token }));
    const start = el.selectionStart ?? values.body.length;
    const end = el.selectionEnd ?? start;
    const body = values.body.slice(0, start) + token + values.body.slice(end);
    setValues((v) => ({ ...v, body }));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const save = () =>
    startTransition(async () => {
      const result = await saveTemplateAction({ event, channel, locale: "id", ...values });
      if (!result.ok) {
        toast.error(Object.values(result.error.fieldErrors ?? {}).find((m) => m?.[0])?.[0] ?? result.error.message);
        return;
      }
      toast.success("Template saved — used from the next message");
      router.refresh();
    });

  const reset = () =>
    startTransition(async () => {
      if (!window.confirm("Discard the customised text and use the built-in default?")) return;
      const result = await resetTemplateAction({ event, channel, locale: "id" });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setValues({ ...defaults, isActive: true });
      toast.success("Reset to default");
      router.refresh();
    });

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
      <Card>
        <CardContent className="grid gap-4">
          {!isWhatsApp ? (
            <Field label="Subject" htmlFor="subject">
              <Input id="subject" value={values.subject} onChange={(e) => setValues((v) => ({ ...v, subject: e.target.value }))} />
            </Field>
          ) : (
            <Field
              label="Approved WhatsApp template name"
              htmlFor="providerTemplateName"
              hint="Must match a template approved in WhatsApp Manager; reminders cannot be sent as free text."
            >
              <Input
                id="providerTemplateName"
                value={values.providerTemplateName}
                onChange={(e) => setValues((v) => ({ ...v, providerTemplateName: e.target.value }))}
                className="font-mono"
              />
            </Field>
          )}

          <Field
            label="Message"
            htmlFor="body"
            hint={isWhatsApp ? `${values.body.length}/${WHATSAPP_BODY_MAX} characters` : `${values.body.length} characters`}
          >
            <Textarea
              id="body"
              ref={bodyRef}
              rows={10}
              value={values.body}
              onChange={(e) => setValues((v) => ({ ...v, body: e.target.value }))}
              className="font-mono text-sm"
              aria-invalid={unknown.length > 0 || (isWhatsApp && values.body.length > WHATSAPP_BODY_MAX) ? true : undefined}
            />
          </Field>

          <div className="grid gap-2">
            <p className="text-sm font-medium">Insert a variable</p>
            <div className="flex flex-wrap gap-1.5">
              {variables.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => insert(v)}
                  className="rounded-md border bg-muted/50 px-2 py-0.5 font-mono text-xs hover:bg-accent"
                >
                  {`{{${v}}}`}
                </button>
              ))}
            </div>
          </div>

          {unknown.length > 0 ? (
            <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
              <AlertTriangle className="size-4" /> Not available for this message: {unknown.map((u) => `{{${u}}}`).join(", ")}
            </p>
          ) : null}
          {orderChanged ? (
            <p className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              The variable order differs from the default. WhatsApp fills parameters by position — make sure the approved
              template uses this order: {order.join(", ")}.
            </p>
          ) : null}

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-[var(--primary)]"
              checked={values.isActive}
              onChange={(e) => setValues((v) => ({ ...v, isActive: e.target.checked }))}
            />
            Use this customised text (when off, the built-in default is sent instead)
          </label>

          <div className="flex flex-wrap justify-between gap-2">
            {customised ? (
              <Button variant="ghost" disabled={pending} onClick={reset}>
                <RotateCcw /> Reset to default
              </Button>
            ) : (
              <span />
            )}
            <Button onClick={save} disabled={pending || unknown.length > 0}>
              {pending ? <Loader2 className="animate-spin" /> : null} Save template
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="h-fit">
        <CardHeader>
          <CardTitle className="text-sm">Preview (sample data)</CardTitle>
        </CardHeader>
        <CardContent>
          {preview ? (
            isWhatsApp ? (
              <div className="rounded-lg rounded-tl-none bg-[#dcf8c6] p-3 text-sm whitespace-pre-line text-slate-900 shadow-sm">{preview.body}</div>
            ) : (
              <div className="grid gap-2 rounded-lg border p-3 text-sm">
                <p className="font-semibold">{preview.subject}</p>
                <p className="whitespace-pre-line text-muted-foreground">{preview.body}</p>
              </div>
            )
          ) : (
            <p className="text-sm text-muted-foreground">Fix the variables to see a preview.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
