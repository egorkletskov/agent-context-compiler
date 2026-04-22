import { readFile } from "node:fs/promises";
import path from "node:path";

export function normalizePath(filePath: string) {
  return filePath.split(path.sep).join("/");
}

export function estimateTokens(text: string) {
  return Math.ceil(text.length / 4);
}

export function clampText(text: string, maxChars: number) {
  if (text.length <= maxChars) {
    return text;
  }

  return `${text.slice(0, maxChars)}\n\n[truncated ${text.length - maxChars} chars]`;
}

export async function readTextFile(filePath: string, maxChars = 16_000) {
  const buffer = await readFile(filePath);
  const text = buffer.toString("utf8");
  return clampText(text, maxChars);
}

export function redactSecrets(text: string) {
  return text
    .replace(/(sk-[A-Za-z0-9_-]{12,})/g, "[REDACTED_OPENAI_KEY]")
    .replace(/(sk-or-[A-Za-z0-9_-]{12,})/g, "[REDACTED_OPENROUTER_KEY]")
    .replace(/(sk-ant-[A-Za-z0-9_-]{12,})/g, "[REDACTED_ANTHROPIC_KEY]")
    .replace(/([A-Za-z0-9_]*API_KEY[A-Za-z0-9_]*\s*=\s*)[^\s\n]+/gi, "$1[REDACTED]")
    .replace(/([A-Za-z0-9_]*TOKEN[A-Za-z0-9_]*\s*=\s*)[^\s\n]+/gi, "$1[REDACTED]")
    .replace(/([A-Za-z0-9_]*SECRET[A-Za-z0-9_]*\s*=\s*)[^\s\n]+/gi, "$1[REDACTED]");
}

export function safeJsonParse<T>(text: string): T | undefined {
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}

export function extractJsonObject(text: string) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] || text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");

  if (start === -1 || end === -1 || end <= start) {
    return candidate.trim();
  }

  return candidate.slice(start, end + 1);
}

export function unique<T>(items: T[]) {
  return Array.from(new Set(items));
}

export function formatList(items: string[]) {
  if (!items.length) {
    return "- None detected";
  }

  return items.map((item) => `- ${item}`).join("\n");
}

export function toTitleCase(input: string) {
  return input
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}
