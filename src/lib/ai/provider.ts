import type { JsonModel } from "../highlights/types"
import { listOllamaModels, ollamaModel } from "../ollama/client"
import { claudeModel, DEFAULT_CLAUDE_MODEL } from "./claude"

export type AiProvider = "claude" | "ollama"

/**
 * AI_PROVIDER=claude in production (needs ANTHROPIC_API_KEY).
 * AI_PROVIDER=ollama, or unset, keeps the local Ollama setup for development.
 */
export function aiProvider(env: NodeJS.ProcessEnv = process.env): AiProvider {
  return env.AI_PROVIDER?.trim().toLowerCase() === "claude" ? "claude" : "ollama"
}

export function aiModelName(env: NodeJS.ProcessEnv = process.env, ollamaModelName = ""): string {
  return aiProvider(env) === "claude" ? env.AI_MODEL?.trim() || DEFAULT_CLAUDE_MODEL : ollamaModelName
}

/**
 * The model used to rank moments, or null when none is reachable.
 * Null makes the pipeline fall back to speech-density ranking (labeled "heuristic").
 */
export async function resolveRankingModel(
  settings: { ollamaBaseUrl: string; ollamaModel: string },
  env: NodeJS.ProcessEnv = process.env,
): Promise<JsonModel | null> {
  if (aiProvider(env) === "claude") {
    // Fail loudly in production rather than silently shipping heuristic clips.
    if (!env.ANTHROPIC_API_KEY?.trim() && env.NODE_ENV === "production") {
      throw new Error("AI_PROVIDER=claude but ANTHROPIC_API_KEY is not set.")
    }
    return claudeModel({ apiKey: env.ANTHROPIC_API_KEY?.trim() || undefined, model: aiModelName(env) })
  }
  try {
    await listOllamaModels(settings.ollamaBaseUrl)
    return ollamaModel(settings.ollamaBaseUrl, settings.ollamaModel)
  } catch {
    return null
  }
}
