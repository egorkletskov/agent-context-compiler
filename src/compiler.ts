import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildCompilerMessages, buildCriticMessages } from "./prompts.js";
import { createProvider, parseContextPack } from "./providers.js";
import { readinessScore, scanRepository } from "./scanner.js";
import type { CompileOptions, ContextPack, Manifest, TokenBudget } from "./types.js";

const OUTPUTS = [
  ["AGENTS.md", "agentsMd"],
  ["agent-brief.md", "agentBriefMd"],
  ["repo-map.md", "repoMapMd"],
  ["commands.md", "commandsMd"],
  ["risk-notes.md", "riskNotesMd"],
  ["first-tasks.md", "firstTasksMd"],
] as const;

export async function compileRepository(options: CompileOptions) {
  const scan = await scanRepository(options.cwd, {
    redact: options.redact,
    includeGlobs: options.includeGlobs,
  });
  const provider = createProvider(options, scan);
  const firstPass = await provider.generate({
    messages: buildCompilerMessages(scan, options.profile, options.budget),
    temperature: 0.15,
    maxTokens: 4200,
  });
  let pack = parseContextPack(firstPass);

  if (options.critic) {
    const critique = await provider.generate({
      messages: buildCriticMessages(scan, options.profile, JSON.stringify(pack)),
      temperature: 0.1,
      maxTokens: 4200,
    });
    pack = parseContextPack(critique);
  }

  const tokenBudget: TokenBudget = {
    budget: options.budget,
    estimatedScanTokens: scan.estimatedTokens,
    includedFiles: scan.importantFiles.map((file) => ({
      path: file.path,
      tokens: file.tokens,
      reason: file.reason,
    })),
  };
  const manifest: Manifest = {
    tool: "agent-context-compiler",
    version: "0.1.0",
    generatedAt: new Date().toISOString(),
    profile: options.profile,
    provider: options.provider,
    model: options.model,
    readinessScore: pack.readinessScore || readinessScore(scan),
    outputs: [...OUTPUTS.map(([file]) => file), "token-budget.json", "manifest.json"],
  };

  if (options.write && !options.dryRun) {
    await writeContextPack(options.outDir, pack, tokenBudget, manifest);
  }

  return {
    scan,
    pack,
    tokenBudget,
    manifest,
  };
}

export async function writeContextPack(
  outDir: string,
  pack: ContextPack,
  tokenBudget: TokenBudget,
  manifest: Manifest,
) {
  await mkdir(outDir, { recursive: true });

  for (const [fileName, key] of OUTPUTS) {
    await writeFile(path.join(outDir, fileName), `${pack[key]}\n`, "utf8");
  }

  await writeFile(path.join(outDir, "token-budget.json"), `${JSON.stringify(tokenBudget, null, 2)}\n`, "utf8");
  await writeFile(path.join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}
