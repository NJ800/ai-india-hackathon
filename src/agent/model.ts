import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import type { Env } from "@/env";
import { AppError } from "@/server/errors";

const notConfigured = (key: string) =>
  new AppError("LLM_NOT_CONFIGURED", `Genie is not configured: set ${key} on the server.`, 503);

/**
 * The LLM behind Genie, chosen by LLM_PROVIDER / LLM_MODEL. Swapping provider
 * is an env change only. Keys are read here and never logged or returned.
 */
export async function genieModel(
  e: Pick<
    Env,
    | "NODE_ENV"
    | "LLM_PROVIDER"
    | "LLM_MODEL"
    | "GOOGLE_GENERATIVE_AI_API_KEY"
    | "GROQ_API_KEY"
    | "OPENROUTER_API_KEY"
  >,
): Promise<LanguageModel> {
  switch (e.LLM_PROVIDER) {
    case "google":
      if (!e.GOOGLE_GENERATIVE_AI_API_KEY) throw notConfigured("GOOGLE_GENERATIVE_AI_API_KEY");
      return createGoogle({ apiKey: e.GOOGLE_GENERATIVE_AI_API_KEY })(e.LLM_MODEL);
    case "groq":
      if (!e.GROQ_API_KEY) throw notConfigured("GROQ_API_KEY");
      return createGroq({ apiKey: e.GROQ_API_KEY })(e.LLM_MODEL);
    case "openrouter":
      if (!e.OPENROUTER_API_KEY) throw notConfigured("OPENROUTER_API_KEY");
      return createOpenAICompatible({
        name: "openrouter",
        baseURL: "https://openrouter.ai/api/v1",
        apiKey: e.OPENROUTER_API_KEY,
      })(e.LLM_MODEL);
    case "script": {
      // Belt and braces: env() already refuses this in production.
      if (e.NODE_ENV === "production") throw notConfigured("a real LLM_PROVIDER");
      const { scriptModel } = await import("./script-model");
      return scriptModel();
    }
  }
}
