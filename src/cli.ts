#!/usr/bin/env node
import path from "node:path";
import { compileRepository } from "./compiler.js";
import { readinessScore, scanRepository } from "./scanner.js";
import type { AgentProfile, CompileOptions, ProviderName } from "./types.js";

const DEFAULT_MODEL = "openai/gpt-5.4-mini";

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || "help";

  if (command === "help" || command === "--help" || command === "-h") {
    printHelp();
    return;
  }

  if (command === "compile") {
    await runCompile(args.slice(1));
    return;
  }

  if (command === "doctor") {
    await runDoctor(args.slice(1));
    return;
  }

  if (command === "scan") {
    await runScan(args.slice(1));
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

async function runCompile(args: string[]) {
  const parsed = parseArgs(args);
  const cwd = path.resolve(parsed.positionals[0] || ".");
  const outDir = path.resolve(cwd, parsed.flags.out || ".agent-context");
  const provider = parseProvider(parsed.flags.provider || "openrouter");
  const profile = parseProfile(parsed.flags.profile || "codex");
  const options: CompileOptions = {
    cwd,
    outDir,
    provider,
    model: parsed.flags.model || defaultModel(provider),
    apiKey: parsed.flags["api-key"],
    baseUrl: parsed.flags["base-url"],
    profile,
    budget: parseNumber(parsed.flags.budget, 12_000),
    dryRun: Boolean(parsed.booleans["dry-run"]),
    write: !parsed.booleans["no-write"],
    redact: !parsed.booleans["no-redact"],
    critic: Boolean(parsed.booleans.critic),
    includeGlobs: [],
  };

  log(`Scanning ${cwd}`);
  const result = await compileRepository(options);
  const outputLabel = options.dryRun || !options.write ? "not written" : options.outDir;

  log(`Readiness score: ${result.manifest.readinessScore}/100`);
  log(`Files scanned: ${result.scan.filesScanned}, selected context tokens: ${result.scan.estimatedTokens}`);
  log(`Context pack: ${outputLabel}`);

  if (options.dryRun || !options.write) {
    console.log(JSON.stringify(result.manifest, null, 2));
  }
}

async function runDoctor(args: string[]) {
  const parsed = parseArgs(args);
  const cwd = path.resolve(parsed.positionals[0] || ".");
  const scan = await scanRepository(cwd, { redact: true });
  const score = readinessScore(scan);

  console.log(`Agent readiness: ${score}/100`);
  console.log(`Files scanned: ${scan.filesScanned}`);
  console.log(`Stack: ${scan.stack.map((item) => item.name).join(", ") || "unknown"}`);
  console.log("Commands:");
  for (const command of scan.commands) {
    console.log(`- ${command.command} (${command.confidence}, ${command.source})`);
  }
  console.log("Risks:");
  for (const risk of scan.risks) {
    console.log(`- [${risk.level}] ${risk.title}${risk.file ? `: ${risk.file}` : ""}`);
  }
}

async function runScan(args: string[]) {
  const parsed = parseArgs(args);
  const cwd = path.resolve(parsed.positionals[0] || ".");
  const scan = await scanRepository(cwd, { redact: !parsed.booleans["no-redact"] });
  console.log(JSON.stringify(scan, null, 2));
}

function parseArgs(args: string[]) {
  const flags: Record<string, string> = {};
  const booleans: Record<string, boolean> = {};
  const positionals: string[] = [];

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (!arg.startsWith("--")) {
      positionals.push(arg);
      continue;
    }

    const key = arg.slice(2);
    const next = args[index + 1];

    if (!next || next.startsWith("--")) {
      booleans[key] = true;
      continue;
    }

    flags[key] = next;
    index += 1;
  }

  return { flags, booleans, positionals };
}

function parseProvider(value: string): ProviderName {
  if (["openrouter", "ollama", "openai-compatible", "mock"].includes(value)) {
    return value as ProviderName;
  }

  throw new Error(`Unsupported provider: ${value}`);
}

function parseProfile(value: string): AgentProfile {
  if (["codex", "claude", "cursor", "generic"].includes(value)) {
    return value as AgentProfile;
  }

  throw new Error(`Unsupported profile: ${value}`);
}

function defaultModel(provider: ProviderName) {
  if (provider === "ollama") {
    return "qwen3:8b";
  }

  if (provider === "mock") {
    return "mock-context-writer";
  }

  return DEFAULT_MODEL;
}

function parseNumber(value: string | undefined, fallback: number) {
  if (!value) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function printHelp() {
  console.log(`Agent Context Compiler

Usage:
  acc compile [repo] --provider openrouter --model openai/gpt-5.4-mini
  acc compile [repo] --provider ollama --model qwen3:8b
  acc doctor [repo]
  acc scan [repo]

Options:
  --out <dir>              Output directory, default .agent-context
  --provider <name>        openrouter | ollama | openai-compatible | mock
  --model <id>             Model id
  --api-key <key>          Provider API key
  --base-url <url>         OpenAI-compatible base URL
  --profile <name>         codex | claude | cursor | generic
  --budget <tokens>        Target context budget, default 12000
  --critic                 Run a second AI critique pass
  --dry-run                Do not write files, print manifest
  --no-write               Same as dry-run for generated outputs
  --no-redact              Disable local secret redaction

Environment:
  OPENROUTER_API_KEY       Used for --provider openrouter
  ACC_API_KEY              Used for --provider openai-compatible
`);
}

function log(message: string) {
  console.log(`[acc] ${message}`);
}

main().catch((error) => {
  console.error(`[acc] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
