import "server-only";
import { z } from "zod";

/** `KEY=` in .env means "not set". */
const emptyToUndefined = (v: unknown) => (v === "" ? undefined : v);

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    /**
     * Which deployment this is, independent of NODE_ENV (`next start` always sets
     * production). Defaults to "production" for production builds; a staging server
     * sets APP_ENV=staging to allow the mock gateway and skip Turnstile.
     */
    APP_ENV: z.enum(["development", "staging", "production"]).optional(),
    /** "memory" is only correct on a single long-running instance (one VM, one process). */
    RATE_LIMIT_STORE: z.enum(["upstash", "memory"]).default("upstash"),
    APP_URL: z.url(),
    APP_SECRET: z.string().min(32, "APP_SECRET must be at least 32 characters"),
    CRON_SECRET: z.string().min(32, "CRON_SECRET must be at least 32 characters"),

    DATABASE_URL: z.url(),

    NEXT_PUBLIC_SUPABASE_URL: z.url(),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
    /** Server-only. Needed to invite parents to the portal. */
    SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),

    NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional(),
    TURNSTILE_SECRET_KEY: z.string().optional(),

    UPSTASH_REDIS_REST_URL: z.string().optional(),
    UPSTASH_REDIS_REST_TOKEN: z.string().optional(),

    NOTIFICATION_DRIVER: z.enum(["log", "live"]).default("log"),
    WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
    WHATSAPP_ACCESS_TOKEN: z.string().optional(),
    WHATSAPP_API_VERSION: z.string().default("v21.0"),
    /** "meta" = WhatsApp Business Cloud API; "waengine" = WA Engine MCP gateway. */
    WHATSAPP_PROVIDER: z.preprocess(emptyToUndefined, z.enum(["meta", "waengine"]).default("meta")),
    /** WA Engine MCP endpoint (Streamable HTTP). May carry the token in its query string. */
    WA_ENGINE_MCP_URL: z.preprocess(emptyToUndefined, z.url().optional()),
    /** WA Engine AppToken, sent as `Authorization: Bearer`. Leave empty if it is in the URL. */
    WA_ENGINE_TOKEN: z.string().optional(),
    /** Claude API key for the WhatsApp agent. Unset = agent stays off. */
    ANTHROPIC_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
    /** Override the agent's model (default claude-opus-5-5). */
    WA_AGENT_MODEL: z.preprocess(emptyToUndefined, z.string().optional()),
    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().default("RACER Academy <noreply@racer-academy.id>"),

    PAYMENT_PROVIDER: z.enum(["mock", "midtrans", "xendit"]).default("mock"),
    MIDTRANS_SERVER_KEY: z.string().optional(),
    MIDTRANS_IS_PRODUCTION: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    XENDIT_SECRET_KEY: z.string().optional(),
    XENDIT_CALLBACK_TOKEN: z.string().optional(),
  })
  .transform((env) => ({ ...env, APP_ENV: env.APP_ENV ?? (env.NODE_ENV === "production" ? "production" : "development") }))
  .superRefine((env, ctx) => {
    const isProd = env.APP_ENV === "production";
    const deployed = env.NODE_ENV === "production";
    if (isProd && !env.TURNSTILE_SECRET_KEY) {
      ctx.addIssue({ code: "custom", path: ["TURNSTILE_SECRET_KEY"], message: "Required in production" });
    }
    if (deployed && env.RATE_LIMIT_STORE === "upstash" && !(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN)) {
      ctx.addIssue({
        code: "custom",
        path: ["UPSTASH_REDIS_REST_URL"],
        message: "Set Upstash, or RATE_LIMIT_STORE=memory on a single-instance server",
      });
    }
    if (isProd && env.PAYMENT_PROVIDER === "mock") {
      ctx.addIssue({ code: "custom", path: ["PAYMENT_PROVIDER"], message: "The mock gateway cannot run in production" });
    }
    if (env.PAYMENT_PROVIDER === "midtrans" && !env.MIDTRANS_SERVER_KEY) {
      ctx.addIssue({ code: "custom", path: ["MIDTRANS_SERVER_KEY"], message: "Required for Midtrans" });
    }
    if (env.PAYMENT_PROVIDER === "xendit" && !(env.XENDIT_SECRET_KEY && env.XENDIT_CALLBACK_TOKEN)) {
      ctx.addIssue({ code: "custom", path: ["XENDIT_SECRET_KEY"], message: "Xendit needs the secret key and callback token" });
    }
    if (env.NOTIFICATION_DRIVER === "live") {
      const whatsappKeys =
        env.WHATSAPP_PROVIDER === "waengine"
          ? (["WA_ENGINE_MCP_URL"] as const)
          : (["WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_ACCESS_TOKEN"] as const);
      // RESEND_API_KEY is optional: without it emails are only logged (see channels/email.ts).
      for (const key of whatsappKeys) {
        if (!env[key]) ctx.addIssue({ code: "custom", path: [key], message: "Required when NOTIFICATION_DRIVER=live" });
      }
    }
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment variables:", z.flattenError(parsed.error).fieldErrors);
  throw new Error("Invalid environment variables — see .env.example");
}

export const env = parsed.data;
