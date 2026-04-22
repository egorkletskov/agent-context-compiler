import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compileRepository } from "../src/compiler.js";

const fixtures = path.join(import.meta.dirname, "fixtures");

describe("compileRepository", () => {
  it("writes a mock context pack", async () => {
    const outDir = await mkdtemp(path.join(os.tmpdir(), "acc-"));

    try {
      const result = await compileRepository({
        cwd: path.join(fixtures, "next-mini"),
        outDir,
        provider: "mock",
        model: "mock-context-writer",
        profile: "codex",
        budget: 12_000,
        dryRun: false,
        write: true,
        redact: true,
        critic: false,
        includeGlobs: [],
      });

      expect(result.pack.agentsMd).toContain("AGENTS.md");
      expect(result.manifest.outputs).toContain("AGENTS.md");
      expect(result.tokenBudget.includedFiles.length).toBeGreaterThan(0);
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  });
});
