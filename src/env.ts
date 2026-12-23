import { z } from "zod";

/** Treat empty strings (e.g. `DATABASE_URL=` in .env) as "not set". */
const optionalString = z.preprocess((v) => (v === "" ? undefined : v), z.string().optional());

const bool = (fallback: boolean) =>
  z
    .preprocess(
      (v) => (v === "" || v === undefined ? String(fallback) : v),
      z.enum(["true", "false"]),
    )
    .transform((v) => v === "true");

const positiveNumber = (fallback: number) =>
  z.preprocess((v) => (v === "" || v === undefined ? fallback : v), z.coerce.number().positive());

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    /** Neon pooled URL. Unset = embedded PGlite (local dev and tests). */
    DATABASE_URL: optionalString.pipe(z.url().optional()),
    /** Secret for signing session JWTs. Required in production. */
    AUTH_SECRET: optionalString.pipe(z.string().min(32).optional()),
    /** Vercel Cron sends "Authorization: Bearer <CRON_SECRET>". Unset → the cron route refuses. */
    CRON_SECRET: optionalString.pipe(z.string().min(32).optional()),
    /** "script" = deterministic test model (local tests only; refused in production). */
    LLM_PROVIDER: z.preprocess(
      (v) => (v === "" || v === undefined ? "google" : v),
      z.enum(["google", "groq", "openrouter", "script"]),
    ),
    LLM_MODEL: z.preprocess(
      (v) => (v === "" || v === undefined ? "gemini-3.5-flash-lite" : v),
      z.string().min(1),
    ),
    GOOGLE_GENERATIVE_AI_API_KEY: optionalString,
    /** Backup Gemini keys (other Google projects), tried in order when the first is rate-limited. */
    GOOGLE_GENERATIVE_AI_API_KEY_2: optionalString,
    GOOGLE_GENERATIVE_AI_API_KEY_3: optionalString,
    /** Groq: the provider when LLM_PROVIDER=groq, otherwise the last backup. */
    GROQ_API_KEY: optionalString,
    /** Groq model used as the last backup (must support tool calling). */
    LLM_FALLBACK_MODEL: z.preprocess(
      (v) => (v === "" || v === undefined ? "openai/gpt-oss-120b" : v),
      z.string().min(1),
    ),
    OPENROUTER_API_KEY: optionalString,
    /**
     * Public base URL of this app (e.g. https://twiggy.vercel.app). Genie's MCP
     * client calls `${APP_URL}/mcp`. Falls back to Vercel's deployment URL, then
     * (dev only) the request origin.
     */
    APP_URL: optionalString.pipe(z.url().optional()),
    VERCEL_URL: optionalString,
    /** Order simulator clock multiplier (1 = real time). */
    SIM_SPEED: positiveNumber(1),
    /** Enforce open_hours (IST) in addition to the dataset's is_open flag. */
    ENFORCE_OPEN_HOURS: bool(false),
    /** Fetch current weather (Open-Meteo, no key) to rank food suggestions. Off in tests. */
    WEATHER_ENABLED: bool(true),
    /** Sign-ups per IP per minute. Raised only for the local browser-test server; capped at 10 in production. */
    SIGNUP_RATE_PER_MIN: positiveNumber(10),
    /** Allow POST /api/eval/token (required for grading). */
    EVAL_TOKEN_ENABLED: bool(true),
    /**
     * Razorpay TEST MODE (B8). Both keys set = "Pay online" is offered on web checkout;
     * unset = it is hidden and the payment routes refuse. Only rzp_test_ keys are accepted.
     */
    RAZORPAY_KEY_ID: optionalString.pipe(
      z
        .string()
        .regex(/^rzp_test_[A-Za-z0-9]+$/, "only Razorpay test-mode keys (rzp_test_…) are allowed")
        .optional(),
    ),
    RAZORPAY_KEY_SECRET: optionalString,
    /** Secret set on the Razorpay webhook. Unset → the webhook route refuses (503). */
    RAZORPAY_WEBHOOK_SECRET: optionalString,
    /** ETA travel speed and fixed pickup buffer. */
    ETA_SPEED_KMPH: positiveNumber(20),
    ETA_PICKUP_BUFFER_MIN: z.preprocess(
      (v) => (v === "" || v === undefined ? 5 : v),
      z.coerce.number().int().nonnegative(),
    ),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production" && !env.AUTH_SECRET) {
      ctx.addIssue({
        code: "custom",
        path: ["AUTH_SECRET"],
        message: "AUTH_SECRET is required in production",
      });
    }
    if (
      env.NODE_ENV === "production" &&
      env.APP_URL &&
      !/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(env.APP_URL)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["APP_URL"],
        message: "must be https in production, except localhost (Genie sends a bearer token to it)",
      });
    }
    if (Boolean(env.RAZORPAY_KEY_ID) !== Boolean(env.RAZORPAY_KEY_SECRET)) {
      ctx.addIssue({
        code: "custom",
        path: ["RAZORPAY_KEY_SECRET"],
        message: "RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set together",
      });
    }
    if (env.NODE_ENV === "production" && env.RAZORPAY_KEY_ID && !env.RAZORPAY_WEBHOOK_SECRET) {
      ctx.addIssue({
        code: "custom",
        path: ["RAZORPAY_WEBHOOK_SECRET"],
        message:
          "required in production when online payment is on (it finishes or refunds payments whose browser closed)",
      });
    }
    if (env.NODE_ENV === "production" && env.LLM_PROVIDER === "script") {
      ctx.addIssue({
        code: "custom",
        path: ["LLM_PROVIDER"],
        message: "the scripted test model is not allowed in production",
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Misconfiguration. Its message lists variable names only, so it is safe to log. */
export class EnvConfigError extends Error {
  override name = "EnvConfigError";
}

/** Parse an env source. Error messages list variable names only, never values. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new EnvConfigError(`Invalid environment configuration: ${problems}`);
  }
  return result.data;
}

let cached: Env | undefined;

/**
 * Validated server env, parsed on first use (not at import), so `next build`
 * succeeds without runtime secrets. Server-only: never import from client code.
 */
export function env(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
