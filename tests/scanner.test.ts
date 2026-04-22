import path from "node:path";
import { describe, expect, it } from "vitest";
import { readinessScore, scanRepository } from "../src/scanner.js";

const fixtures = path.join(import.meta.dirname, "fixtures");

describe("scanRepository", () => {
  it("detects a Next.js TypeScript repository", async () => {
    const scan = await scanRepository(path.join(fixtures, "next-mini"));
    const stack = scan.stack.map((item) => item.name);

    expect(stack).toContain("Next.js");
    expect(stack).toContain("TypeScript");
    expect(scan.commands.map((command) => command.command)).toContain("npm run build");
    expect(scan.importantFiles.some((file) => file.path === "package.json")).toBe(true);
    expect(readinessScore(scan)).toBeGreaterThan(60);
  });

  it("detects a Python API repository", async () => {
    const scan = await scanRepository(path.join(fixtures, "python-api"));
    const stack = scan.stack.map((item) => item.name);

    expect(stack).toContain("Python");
    expect(scan.commands.map((command) => command.command)).toContain("python -m pytest");
    expect(scan.tree).toContain("app/main.py");
  });
});
