import type { ProviderId } from "./providers.js";

/** A fully resolved model spec */
export interface ModelSpec {
  provider: ProviderId;
  /** The model ID as the provider's CLI expects it, e.g. "opus" for Claude CLI, "gemini-2.0-flash" for others */
  modelId: string;
  /** Full opencode-style string, e.g. "anthropic/claude-opus-4-6" */
  opencodeModel: string;
}

/**
 * Well-known shorthand aliases.
 * Usage in chat: @opus, @sonnet, @haiku, @gemini, @gpt4o, etc.
 */
const ALIASES: Record<string, ModelSpec> = {
  // Anthropic - use CLI aliases
  opus:    { provider: "anthropic", modelId: "opus",   opencodeModel: "anthropic/claude-opus-4-6" },
  sonnet:  { provider: "anthropic", modelId: "sonnet", opencodeModel: "anthropic/claude-sonnet-4-6" },
  haiku:   { provider: "anthropic", modelId: "haiku",  opencodeModel: "anthropic/claude-haiku-4-5" },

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

  // Ollama (local models)
  llama3: { provider: "ollama", modelId: "llama3.1:8b", opencodeModel: "ollama/llama3.1:8b" },
  "llama3-70b": { provider: "ollama", modelId: "llama3.1:70b", opencodeModel: "ollama/llama3.1:70b" },
  qwen: { provider: "ollama", modelId: "qwen2.5:32b", opencodeModel: "ollama/qwen2.5:32b" },
  deepseek: { provider: "ollama", modelId: "deepseek-r1:8b", opencodeModel: "ollama/deepseek-r1:8b" },
  phi: { provider: "ollama", modelId: "phi4:latest", opencodeModel: "ollama/phi4:latest" },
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
 * Supported syntax (at start of message):
 *   opus hello world
 *   gemini explain this
 *   gpt4o test
 *   google/gemini-2.5-pro test
 *   openrouter/deepseek/deepseek-r1 question
 *
 * Returns { spec, cleaned } where cleaned has the model specifier removed.
 */
export function extractModel(
  message: string,
  defaultSpec: ModelSpec,
): { spec: ModelSpec; cleaned: string } {
  const words = message.trim().split(/\s+/);
  if (words.length === 0) {
    return { spec: defaultSpec, cleaned: message };
  }

  const firstWord = words[0].toLowerCase();
  const resolved = resolveModel(firstWord);

  if (resolved) {
    return {
      spec: resolved,
      cleaned: words.slice(1).join(" ").trim(),
    };
  }

  return { spec: defaultSpec, cleaned: message };
}

export { ALIASES };
export type { ProviderId };
