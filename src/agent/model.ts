import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import type { LanguageModel } from "ai";
import type { Env } from "@/env";
import { AppError } from "@/server/errors";
import { withFallback, type FallbackOptions } from "./fallback";

const notConfigured = (key: string) =>
  new AppError("LLM_NOT_CONFIGURED", `Genie is not configured: set ${key} on the server.`, 503);

type ModelEnv = Pick<
  Env,
  | "NODE_ENV"
  | "LLM_PROVIDER"
  | "LLM_MODEL"
  | "GOOGLE_GENERATIVE_AI_API_KEY"
  | "GROQ_API_KEY"
  | "OPENROUTER_API_KEY"
> &
  Partial<
    Pick<
      Env,
      "GOOGLE_GENERATIVE_AI_API_KEY_2" | "GOOGLE_GENERATIVE_AI_API_KEY_3" | "LLM_FALLBACK_MODEL"
    >
  >;

/** Link cooldowns for this server instance, shared by every chat request's chain. */
const LINK_COOLDOWNS = new Map<string, number>();

/** The Groq model used when Groq is only the backup (see env LLM_FALLBACK_MODEL). */
const DEFAULT_GROQ_FALLBACK = "openai/gpt-oss-120b";

/**
 * The LLM behind Genie, chosen by LLM_PROVIDER / LLM_MODEL. Swapping provider
 * is an env change only. Keys are read here and never logged or returned.
 *
 * Backups, each used only when its key is set, in this order:
 * 1. the same Gemini model on GOOGLE_GENERATIVE_AI_API_KEY_2, then _3
 *    (keys from other Google projects, so each has its own quota);
 * 2. Groq (GROQ_API_KEY) with LLM_FALLBACK_MODEL.
 * With no backup keys this is exactly the single model it always was.
 */
export async function genieModel(
  e: ModelEnv,
  { onServe }: Pick<FallbackOptions, "onServe"> = {},
): Promise<LanguageModel> {
  return chainModel(await modelChain(e), { onServe });
}

/** A chain as one model. One link and nobody asking which served: the plain model. */
export function chainModel(
  chain: readonly LanguageModelV4[],
  { onServe }: Pick<FallbackOptions, "onServe"> = {},
): LanguageModel {
  if (chain.length === 1 && !onServe) return chain[0]!;
  return withFallback(chain, { onServe, cooldowns: LINK_COOLDOWNS });
}

/** The models Genie tries, in order (exported for tests). */
export async function modelChain(e: ModelEnv): Promise<LanguageModelV4[]> {
  switch (e.LLM_PROVIDER) {
    case "google": {
      if (!e.GOOGLE_GENERATIVE_AI_API_KEY) throw notConfigured("GOOGLE_GENERATIVE_AI_API_KEY");
      const geminiKeys = [
        e.GOOGLE_GENERATIVE_AI_API_KEY,
        e.GOOGLE_GENERATIVE_AI_API_KEY_2,
        e.GOOGLE_GENERATIVE_AI_API_KEY_3,
      ].filter((key): key is string => Boolean(key));
      const gemini = geminiKeys.map((apiKey) => createGoogle({ apiKey })(e.LLM_MODEL));
      return [...gemini, ...groqBackup(e)];
    }
    case "groq":
      if (!e.GROQ_API_KEY) throw notConfigured("GROQ_API_KEY");
      return [createGroq({ apiKey: e.GROQ_API_KEY })(e.LLM_MODEL)];
    case "openrouter":
      if (!e.OPENROUTER_API_KEY) throw notConfigured("OPENROUTER_API_KEY");
      return [
        createOpenAICompatible({
          name: "openrouter",
          baseURL: "https://openrouter.ai/api/v1",
          apiKey: e.OPENROUTER_API_KEY,
        })(e.LLM_MODEL),
        ...groqBackup(e),
      ];
    case "script": {
      // Belt and braces: env() already refuses this in production.
      if (e.NODE_ENV === "production") throw notConfigured("a real LLM_PROVIDER");
      const { scriptModel } = await import("./script-model");
      return [scriptModel()];
    }
  }
}

function groqBackup(e: ModelEnv): LanguageModelV4[] {
  if (!e.GROQ_API_KEY) return [];
  return [createGroq({ apiKey: e.GROQ_API_KEY })(e.LLM_FALLBACK_MODEL ?? DEFAULT_GROQ_FALLBACK)];
}
