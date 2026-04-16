/**
 * Provider definitions.
 *
 * Each provider maps to a CLI runner and an env var for its API key.
 * "claude" CLI is used for Anthropic-only sessions (native tool use, permissions, etc.)
 * "opencode" is used for everything else (and also works for Anthropic).
 */

export type ProviderId =
  | "anthropic"
  | "openai"
  | "google"
  | "openrouter"
  | "ollama"
  | "mistral"
  | "groq";

export type CliRunner = "claude" | "opencode";

export interface Provider {
  id: ProviderId;
  name: string;
  /** Env var that holds the API key. Ollama needs no key. */
  envKey: string | null;
  /** Which CLI to spawn for agentic sessions */
  cli: CliRunner;
  /** Prefix used when passing model to opencode, e.g. "anthropic" → "anthropic/claude-opus-4-6" */
  opencodePrefix: string;
}

export const PROVIDERS: Record<ProviderId, Provider> = {
  anthropic: {
    id: "anthropic",
    name: "Anthropic",
    envKey: "ANTHROPIC_API_KEY",
    cli: "claude",
    opencodePrefix: "anthropic",
  },
  openai: {
    id: "openai",
    name: "OpenAI",
    envKey: "OPENAI_API_KEY",
    cli: "opencode",
    opencodePrefix: "openai",
  },
  google: {
    id: "google",
    name: "Google",
    envKey: "GOOGLE_API_KEY",
    cli: "opencode",
    opencodePrefix: "google",
  },
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    envKey: "OPENROUTER_API_KEY",
    cli: "opencode",
    opencodePrefix: "openrouter",
  },
  ollama: {
    id: "ollama",
    name: "Ollama",
    envKey: null,
    cli: "opencode",
    opencodePrefix: "ollama",
  },
  mistral: {
    id: "mistral",
    name: "Mistral",
    envKey: "MISTRAL_API_KEY",
    cli: "opencode",
    opencodePrefix: "mistral",
  },
  groq: {
    id: "groq",
    name: "Groq",
    envKey: "GROQ_API_KEY",
    cli: "opencode",
    opencodePrefix: "groq",
  },
};

export function getProvider(id: ProviderId): Provider {
  return PROVIDERS[id];
}

/** Check whether a provider's API key is present in the environment */
export function isProviderAvailable(provider: Provider): boolean {
  if (provider.envKey === null) return true; // Ollama needs no key
  return Boolean(process.env[provider.envKey]);
}

/** Return all providers that have their API key set */
export function availableProviders(): Provider[] {
  return Object.values(PROVIDERS).filter(isProviderAvailable);
}
