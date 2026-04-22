import type { CompileOptions, ContextPack, RepositoryScan } from "./types.js";
import { extractJsonObject, safeJsonParse } from "./utils.js";

type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

type GenerateInput = {
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
};

export interface AiProvider {
  generate(input: GenerateInput): Promise<string>;
}

export function createProvider(options: CompileOptions, scan: RepositoryScan): AiProvider {
  if (options.provider === "mock") {
    return new MockProvider(scan);
  }

  const baseUrl = resolveBaseUrl(options);
  const apiKey = resolveApiKey(options);

  if (options.provider !== "ollama" && !apiKey) {
    throw new Error(
      `Missing API key for ${options.provider}. Pass --api-key or set ${apiKeyEnvName(options.provider)}.`,
    );
  }

  return new OpenAICompatibleProvider({
    baseUrl,
    apiKey: apiKey || "ollama",
    model: options.model,
    provider: options.provider,
  });
}

export function parseContextPack(text: string) {
  const json = extractJsonObject(text);
  const parsed = safeJsonParse<Partial<ContextPack>>(json);

  if (!parsed) {
    throw new Error("Model did not return valid JSON context pack.");
  }

  return normalizeContextPack(parsed);
}

function normalizeContextPack(pack: Partial<ContextPack>): ContextPack {
  return {
    agentsMd: requireString(pack.agentsMd, "agentsMd"),
    agentBriefMd: requireString(pack.agentBriefMd, "agentBriefMd"),
    repoMapMd: requireString(pack.repoMapMd, "repoMapMd"),
    commandsMd: requireString(pack.commandsMd, "commandsMd"),
    riskNotesMd: requireString(pack.riskNotesMd, "riskNotesMd"),
    firstTasksMd: requireString(pack.firstTasksMd, "firstTasksMd"),
    readinessScore: normalizeScore(pack.readinessScore),
    missingContext: Array.isArray(pack.missingContext)
      ? pack.missingContext.filter((item): item is string => typeof item === "string")
      : [],
    criticNotes: typeof pack.criticNotes === "string" ? pack.criticNotes : undefined,
  };
}

function requireString(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Model response missing ${field}.`);
  }

  return value.trim();
}

function normalizeScore(value: unknown) {
  const score = typeof value === "number" && Number.isFinite(value) ? value : 70;
  return Math.max(0, Math.min(100, Math.round(score)));
}

class OpenAICompatibleProvider implements AiProvider {
  constructor(
    private readonly config: {
      baseUrl: string;
      apiKey: string;
      model: string;
      provider: CompileOptions["provider"];
    },
  ) {}

  async generate(input: GenerateInput) {
    const response = await fetch(`${this.config.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        model: this.config.model,
        messages: input.messages,
        temperature: input.temperature ?? 0.2,
        max_tokens: input.maxTokens ?? 3500,
        response_format: { type: "json_object" },
      }),
    });

    const text = await response.text();
    const json = text ? safeJsonParse<Record<string, unknown>>(text) : undefined;

    if (!response.ok) {
      throw new Error(readProviderError(json) || response.statusText);
    }

    const choices = Array.isArray(json?.choices) ? json?.choices : [];
    const first = choices[0] as Record<string, unknown> | undefined;
    const message = first?.message as Record<string, unknown> | undefined;
    const content = message?.content;

    if (typeof content !== "string" || !content.trim()) {
      throw new Error("Provider returned an empty response.");
    }

    return content;
  }

  private headers() {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${this.config.apiKey}`,
    };

    if (this.config.provider === "openrouter") {
      headers["HTTP-Referer"] = "https://github.com/egorkletskov/agent-context-compiler";
      headers["X-OpenRouter-Title"] = "Agent Context Compiler";
    }

    return headers;
  }
}

class MockProvider implements AiProvider {
  constructor(private readonly scan: RepositoryScan) {}

  async generate() {
    const stack = this.scan.stack.map((item) => item.name).join(", ") || "unknown stack";
    const commands = this.scan.commands.map((command) => `- ${command.command} (${command.source})`).join("\n");
    const risks = this.scan.risks.map((risk) => `- [${risk.level}] ${risk.title}: ${risk.detail}`).join("\n");
    const score = Math.max(50, Math.min(90, 70 + this.scan.commands.length * 2 - this.scan.risks.length * 2));

    return JSON.stringify({
      agentsMd: `# AGENTS.md\n\nWork as a senior engineer in this repository. Detected stack: ${stack}.\n\n## Workflow\n- Read the relevant files before editing.\n- Prefer existing scripts and patterns.\n- Run the commands listed in commands.md before finishing when applicable.\n- Do not touch secrets, generated outputs, or unrelated files.\n\n## Verification\n${commands || "- Identify the right verification command before editing."}`,
      agentBriefMd: `# Agent Brief\n\nThis repository contains ${this.scan.filesScanned} scanned files. Main stack signals: ${stack}. Use this context pack as the first orientation step before coding.`,
      repoMapMd: `# Repo Map\n\n${this.scan.tree}`,
      commandsMd: `# Commands\n\n${commands || "- No commands detected."}`,
      riskNotesMd: `# Risk Notes\n\n${risks || "- No notable risks detected."}`,
      firstTasksMd:
        "# First Tasks\n\n- Confirm install/build commands.\n- Inspect the highest-risk files before editing.\n- Update AGENTS.md if repository conventions become clearer.",
      readinessScore: score,
      missingContext: this.scan.commands.length ? [] : ["No explicit test/build command found."],
      criticNotes: "Mock provider used. Run with OpenRouter or Ollama for AI-authored context.",
    });
  }
}

function resolveBaseUrl(options: CompileOptions) {
  if (options.baseUrl) {
    return options.baseUrl;
  }

  if (options.provider === "openrouter") {
    return "https://openrouter.ai/api/v1";
  }

  if (options.provider === "ollama") {
    return "http://localhost:11434/v1";
  }

  return "https://api.openai.com/v1";
}

function resolveApiKey(options: CompileOptions) {
  if (options.apiKey) {
    return options.apiKey;
  }

  if (options.provider === "openrouter") {
    return process.env.OPENROUTER_API_KEY;
  }

  if (options.provider === "openai-compatible") {
    return process.env.ACC_API_KEY || process.env.OPENAI_API_KEY;
  }

  return undefined;
}

function apiKeyEnvName(provider: CompileOptions["provider"]) {
  if (provider === "openrouter") {
    return "OPENROUTER_API_KEY";
  }

  if (provider === "openai-compatible") {
    return "ACC_API_KEY or OPENAI_API_KEY";
  }

  return "API key env var";
}

function readProviderError(json: Record<string, unknown> | undefined) {
  const error = json?.error as Record<string, unknown> | undefined;
  const message = error?.message || json?.message;
  return typeof message === "string" ? message : undefined;
}
