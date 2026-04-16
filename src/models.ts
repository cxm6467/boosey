import type { ProviderId } from "./providers.js";

/** A fully resolved model spec */
export interface ModelSpec {
  provider: ProviderId;
  /** The model ID as the provider expects it, e.g. "claude-opus-4-6" */
  modelId: string;
  /** Full opencode-style string, e.g. "anthropic/claude-opus-4-6" */
  opencodeModel: string;
}

/**
 * Well-known shorthand aliases.
 * Usage in chat: @opus, @sonnet, @haiku, @gemini, @gpt4o, etc.
 */
const ALIASES: Record<string, ModelSpec> = {
  // Anthropic
  opus:    { provider: "anthropic", modelId: "claude-opus-4-6",            opencodeModel: "anthropic/claude-opus-4-6" },
  sonnet:  { provider: "anthropic", modelId: "claude-sonnet-4-6",          opencodeModel: "anthropic/claude-sonnet-4-6" },
  haiku:   { provider: "anthropic", modelId: "claude-haiku-4-5-20251001",  opencodeModel: "anthropic/claude-haiku-4-5-20251001" },

  // Google
  gemini:      { provider: "google", modelId: "gemini-2.0-flash",      opencodeModel: "google/gemini-2.0-flash" },
  "gemini-pro": { provider: "google", modelId: "gemini-2.5-pro",        opencodeModel: "google/gemini-2.5-pro" },

  // OpenAI
  gpt4o:  { provider: "openai", modelId: "gpt-4o",       opencodeModel: "openai/gpt-4o" },
  gpt4:   { provider: "openai", modelId: "gpt-4-turbo",  opencodeModel: "openai/gpt-4-turbo" },
  o3:     { provider: "openai", modelId: "o3",            opencodeModel: "openai/o3" },
  "o3-mini": { provider: "openai", modelId: "o3-mini",   opencodeModel: "openai/o3-mini" },

  // Groq
  llama:  { provider: "groq", modelId: "llama-3.3-70b-versatile", opencodeModel: "groq/llama-3.3-70b-versatile" },

  // Mistral
  mistral: { provider: "mistral", modelId: "mistral-large-latest", opencodeModel: "mistral/mistral-large-latest" },
};

const PROVIDER_IDS = new Set<ProviderId>([
  "anthropic", "openai", "google", "openrouter", "ollama", "mistral", "groq",
]);

function isProviderId(s: string): s is ProviderId {
  return PROVIDER_IDS.has(s as ProviderId);
}

/**
 * Resolve a model string to a ModelSpec.
 *
 * Accepts:
 *   - Alias:                   "opus", "gemini", "gpt4o" …
 *   - provider/model:          "google/gemini-2.0-flash", "openrouter/deepseek/deepseek-r1"
 *   - Anthropic full ID:       "claude-opus-4-6"
 *
 * Returns undefined if unrecognized.
 */
export function resolveModel(input: string): ModelSpec | undefined {
  const lower = input.toLowerCase().trim();

  // 1. Alias lookup
  if (lower in ALIASES) return ALIASES[lower];

  // 2. provider/model format
  const slashIdx = lower.indexOf("/");
  if (slashIdx !== -1) {
    const prefix = lower.slice(0, slashIdx) as ProviderId;
    const rest = input.slice(slashIdx + 1); // preserve original casing
    if (isProviderId(prefix)) {
      return {
        provider: prefix,
        modelId: rest,
        opencodeModel: `${prefix}/${rest}`,
      };
    }
  }

  // 3. Bare Anthropic model ID (claude-*)
  if (lower.startsWith("claude-")) {
    return {
      provider: "anthropic",
      modelId: input,
      opencodeModel: `anthropic/${input}`,
    };
  }

  return undefined;
}

/**
 * Extract a model specifier from a chat message.
 *
 * Supported syntax (anywhere in the message):
 *   @opus  @gemini  @gpt4o
 *   @google/gemini-2.5-pro
 *   @openrouter/deepseek/deepseek-r1
 *
 * Returns { spec, cleaned } where cleaned has the @specifier removed.
 */
export function extractModel(
  message: string,
  defaultSpec: ModelSpec,
): { spec: ModelSpec; cleaned: string } {
  // Match @word, @word/word, @word/word/word etc.
  const match = message.match(/@([\w/-]+)/);
  if (match) {
    const resolved = resolveModel(match[1]);
    if (resolved) {
      return {
        spec: resolved,
        cleaned: message.replace(match[0], "").trim(),
      };
    }
  }
  return { spec: defaultSpec, cleaned: message };
}

export { ALIASES };
export type { ProviderId };
