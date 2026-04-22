import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import {
  type FileSummary,
  type ProjectCommand,
  type RepositoryScan,
  type RiskNote,
  type StackSignal,
} from "./types.js";
import {
  clampText,
  estimateTokens,
  normalizePath,
  readTextFile,
  redactSecrets,
  safeJsonParse,
  unique,
} from "./utils.js";

const DEFAULT_IGNORES = [
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  "out",
  "coverage",
  ".venv",
  "venv",
  "__pycache__",
  ".pytest_cache",
  ".turbo",
  ".cache",
  ".agent-context",
];

const IMPORTANT_FILES = [
  "package.json",
  "pnpm-workspace.yaml",
  "turbo.json",
  "tsconfig.json",
  "next.config.js",
  "next.config.ts",
  "vite.config.ts",
  "pyproject.toml",
  "requirements.txt",
  "Dockerfile",
  "docker-compose.yml",
  "compose.yml",
  "prisma/schema.prisma",
  "README.md",
  "AGENTS.md",
  "CLAUDE.md",
  "wrangler.toml",
  "wrangler.jsonc",
  "vercel.json",
];

const ENTRYPOINT_PATTERNS = [
  /^src\/app\/page\.(tsx|ts|jsx|js)$/,
  /^src\/app\/layout\.(tsx|ts|jsx|js)$/,
  /^src\/main\.(tsx|ts|jsx|js)$/,
  /^src\/index\.(tsx|ts|jsx|js)$/,
  /^app\/main\.py$/,
  /^main\.py$/,
  /^src\/cli\.ts$/,
  /^src\/index\.ts$/,
];

export async function scanRepository(root: string, options?: { redact?: boolean; includeGlobs?: string[] }) {
  const resolvedRoot = path.resolve(root);
  const files = await walkFiles(resolvedRoot);
  const filtered = files.filter((file) => !shouldIgnore(file.relative));
  const stats = await Promise.all(
    filtered.map(async (file) => {
      const fileStat = await stat(file.absolute);
      return {
        ...file,
        bytes: fileStat.size,
      };
    }),
  );
  const candidates = selectImportantFiles(stats);
  const importantFiles: FileSummary[] = [];

  for (const file of candidates) {
    const content = await safeReadImportantFile(file.absolute, options?.redact ?? true);
    importantFiles.push({
      path: file.relative,
      bytes: file.bytes,
      language: detectLanguage(file.relative),
      tokens: estimateTokens(content),
      reason: importanceReason(file.relative),
      content,
    });
  }

  const packageJson = await readPackageJson(resolvedRoot);
  const stack = detectStack(stats.map((file) => file.relative), packageJson);
  const commands = detectCommands(resolvedRoot, packageJson, stats.map((file) => file.relative));
  const risks = detectRisks(stats, commands);
  const tree = renderTree(stats.map((file) => file.relative).sort(), 220);
  const estimatedTokens = importantFiles.reduce((sum, file) => sum + file.tokens, 0);

  return {
    root: resolvedRoot,
    generatedAt: new Date().toISOString(),
    filesScanned: stats.length,
    filesIncluded: importantFiles.length,
    totalBytes: stats.reduce((sum, file) => sum + file.bytes, 0),
    estimatedTokens,
    tree,
    packageManager: detectPackageManager(stats.map((file) => file.relative)),
    stack,
    commands,
    risks,
    importantFiles,
    ignoredPatterns: DEFAULT_IGNORES,
  } satisfies RepositoryScan;
}

async function walkFiles(root: string, current = root): Promise<Array<{ absolute: string; relative: string }>> {
  const entries = await readdir(current, { withFileTypes: true });
  const result: Array<{ absolute: string; relative: string }> = [];

  for (const entry of entries) {
    const absolute = path.join(current, entry.name);
    const relative = normalizePath(path.relative(root, absolute));

    if (shouldIgnore(relative)) {
      continue;
    }

    if (entry.isDirectory()) {
      result.push(...(await walkFiles(root, absolute)));
    } else if (entry.isFile()) {
      result.push({ absolute, relative });
    }
  }

  return result;
}

function shouldIgnore(relative: string) {
  const parts = relative.split("/");
  return parts.some((part) => DEFAULT_IGNORES.includes(part));
}

function selectImportantFiles(files: Array<{ absolute: string; relative: string; bytes: number }>) {
  const selected = files.filter((file) => {
    if (file.bytes > 80_000) {
      return false;
    }

    return IMPORTANT_FILES.includes(file.relative) || ENTRYPOINT_PATTERNS.some((pattern) => pattern.test(file.relative));
  });

  const sourceFallbacks = files
    .filter((file) => file.bytes <= 32_000)
    .filter((file) => /\.(ts|tsx|js|jsx|py|go|rs)$/.test(file.relative))
    .filter((file) => file.relative.startsWith("src/") || file.relative.startsWith("app/"))
    .slice(0, 20);

  const byPath = new Map([...selected, ...sourceFallbacks].map((file) => [file.relative, file]));
  return Array.from(byPath.values()).slice(0, 36);
}

async function safeReadImportantFile(filePath: string, shouldRedact: boolean) {
  try {
    const content = await readTextFile(filePath, 18_000);
    return shouldRedact ? redactSecrets(content) : content;
  } catch {
    return "[unreadable file]";
  }
}

async function readPackageJson(root: string) {
  try {
    const text = await readTextFile(path.join(root, "package.json"), 40_000);
    return safeJsonParse<Record<string, unknown>>(text);
  } catch {
    return undefined;
  }
}

function detectStack(files: string[], packageJson?: Record<string, unknown>) {
  const stack: StackSignal[] = [];
  const deps = getPackageDeps(packageJson);

  addStack(stack, "Node.js", files.includes("package.json"), ["package.json"]);
  addStack(stack, "TypeScript", files.includes("tsconfig.json") || deps.has("typescript"), ["tsconfig.json", "typescript"]);
  addStack(stack, "React", deps.has("react"), ["react dependency"]);
  addStack(stack, "Next.js", deps.has("next") || files.some((file) => file.startsWith("src/app/")), [
    "next dependency",
    "app router files",
  ]);
  addStack(stack, "Vite", files.some((file) => file.startsWith("vite.config.")) || deps.has("vite"), ["vite config"]);
  addStack(stack, "Python", files.some((file) => file.endsWith(".py") || file === "pyproject.toml"), [
    "Python files",
    "pyproject.toml",
  ]);
  addStack(stack, "FastAPI", deps.has("fastapi") || files.some((file) => file.includes("fastapi")), [
    "FastAPI dependency or imports",
  ]);
  addStack(stack, "Docker", files.some((file) => file === "Dockerfile" || file.includes("docker-compose")), [
    "Dockerfile",
    "compose file",
  ]);
  addStack(stack, "Prisma", files.includes("prisma/schema.prisma"), ["prisma/schema.prisma"]);
  addStack(stack, "Vercel", files.includes("vercel.json"), ["vercel.json"]);
  addStack(stack, "Cloudflare Workers", files.some((file) => file.startsWith("wrangler.")), ["wrangler config"]);

  return stack;
}

function addStack(stack: StackSignal[], name: string, detected: boolean, evidence: string[]) {
  if (!detected) {
    return;
  }

  stack.push({
    name,
    evidence,
    confidence: evidence.length > 1 ? "high" : "medium",
  });
}

function getPackageDeps(packageJson?: Record<string, unknown>) {
  const deps = new Set<string>();

  for (const key of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
    const value = packageJson?.[key];
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const dep of Object.keys(value)) {
        deps.add(dep);
      }
    }
  }

  return deps;
}

function detectCommands(root: string, packageJson: Record<string, unknown> | undefined, files: string[]) {
  const commands: ProjectCommand[] = [];
  const scripts = packageJson?.scripts;
  const packageManager = detectPackageManager(files) || "npm";

  if (scripts && typeof scripts === "object" && !Array.isArray(scripts)) {
    for (const [name, script] of Object.entries(scripts)) {
      if (typeof script === "string") {
        commands.push({
          name,
          command: `${packageManager} run ${name}`,
          source: "package.json",
          confidence: ["test", "lint", "build", "typecheck", "check"].includes(name) ? "high" : "medium",
        });
      }
    }
  }

  if (files.includes("Makefile")) {
    commands.push({
      name: "make",
      command: "make",
      source: "Makefile",
      confidence: "medium",
    });
  }

  if (files.includes("pyproject.toml")) {
    commands.push({
      name: "python-tests",
      command: "python -m pytest",
      source: "pyproject.toml",
      confidence: "medium",
    });
  }

  if (files.includes("docker-compose.yml") || files.includes("compose.yml")) {
    commands.push({
      name: "compose-up",
      command: "docker compose up",
      source: "compose file",
      confidence: "medium",
    });
  }

  if (!commands.length && root) {
    commands.push({
      name: "inspect",
      command: "ls && find . -maxdepth 2 -type f | sort",
      source: "fallback",
      confidence: "low",
    });
  }

  return commands;
}

function detectPackageManager(files: string[]) {
  if (files.includes("pnpm-lock.yaml")) {
    return "pnpm";
  }
  if (files.includes("yarn.lock")) {
    return "yarn";
  }
  if (files.includes("bun.lockb") || files.includes("bun.lock")) {
    return "bun";
  }
  if (files.includes("package-lock.json")) {
    return "npm";
  }
  return undefined;
}

function detectRisks(files: Array<{ relative: string; bytes: number }>, commands: ProjectCommand[]) {
  const risks: RiskNote[] = [];
  const paths = files.map((file) => file.relative);

  for (const file of files) {
    if (/\.env($|\.)/.test(file.relative)) {
      risks.push({
        level: "high",
        title: "Environment file present",
        detail: "Do not send env files to remote models. Use redaction or exclude them.",
        file: file.relative,
      });
    }

    if (file.bytes > 500_000) {
      risks.push({
        level: "medium",
        title: "Large file",
        detail: "Large files can dominate the agent context and should usually be summarized or excluded.",
        file: file.relative,
      });
    }

    if (/migration|prisma|schema|auth|payment|stripe|billing/i.test(file.relative)) {
      risks.push({
        level: "medium",
        title: "Sensitive implementation area",
        detail: "Agents should inspect this area carefully and avoid speculative edits.",
        file: file.relative,
      });
    }
  }

  if (!commands.some((command) => command.name.includes("test"))) {
    risks.push({
      level: "low",
      title: "No obvious test command",
      detail: "The generated agent instructions should ask agents to identify the right verification command before editing.",
    });
  }

  if (!commands.some((command) => command.name.includes("lint") || command.name.includes("check"))) {
    risks.push({
      level: "low",
      title: "No obvious lint/check command",
      detail: "The repository may need manual verification guidance.",
    });
  }

  if (paths.some((file) => file.includes("package-lock.json")) && paths.some((file) => file.includes("pnpm-lock.yaml"))) {
    risks.push({
      level: "medium",
      title: "Multiple package manager locks",
      detail: "Agents should not mix package managers without explicit approval.",
    });
  }

  return risks;
}

function renderTree(files: string[], limit: number) {
  const visible = files.slice(0, limit);
  const suffix = files.length > limit ? `\n... ${files.length - limit} more files` : "";
  return `${visible.map((file) => `- ${file}`).join("\n")}${suffix}`;
}

function importanceReason(relative: string) {
  if (IMPORTANT_FILES.includes(relative)) {
    return "project configuration or documentation";
  }

  if (ENTRYPOINT_PATTERNS.some((pattern) => pattern.test(relative))) {
    return "application entrypoint";
  }

  return "representative source file";
}

function detectLanguage(relative: string) {
  const extension = path.extname(relative);
  const names: Record<string, string> = {
    ".ts": "TypeScript",
    ".tsx": "TypeScript React",
    ".js": "JavaScript",
    ".jsx": "JavaScript React",
    ".py": "Python",
    ".json": "JSON",
    ".md": "Markdown",
    ".toml": "TOML",
    ".yaml": "YAML",
    ".yml": "YAML",
    ".prisma": "Prisma",
  };

  return names[extension] || "Text";
}

export function renderScanDigest(scan: RepositoryScan) {
  const stack = scan.stack.map((item) => `${item.name} (${item.confidence})`).join(", ") || "unknown";
  const commands = scan.commands.map((command) => `${command.name}: ${command.command}`).join("\n");
  const risks = scan.risks.map((risk) => `${risk.level.toUpperCase()}: ${risk.title}${risk.file ? ` (${risk.file})` : ""} - ${risk.detail}`).join("\n");
  const files = scan.importantFiles
    .map(
      (file) =>
        `### ${file.path}\nReason: ${file.reason}\nLanguage: ${file.language}\nEstimated tokens: ${file.tokens}\n\n\`\`\`\n${clampText(file.content || "", 5_000)}\n\`\`\``,
    )
    .join("\n\n");

  return `Repository: ${scan.root}
Generated: ${scan.generatedAt}
Files scanned: ${scan.filesScanned}
Included files: ${scan.filesIncluded}
Estimated selected tokens: ${scan.estimatedTokens}
Package manager: ${scan.packageManager || "unknown"}
Detected stack: ${stack}

File tree:
${scan.tree}

Commands:
${commands || "No commands detected"}

Risk notes:
${risks || "No risks detected"}

Important file excerpts:
${files}`;
}

export function readinessScore(scan: RepositoryScan) {
  let score = 50;

  if (scan.stack.length) score += 10;
  if (scan.commands.some((command) => command.name.includes("test"))) score += 10;
  if (scan.commands.some((command) => command.name.includes("lint") || command.name.includes("check"))) score += 10;
  if (scan.importantFiles.some((file) => file.path === "README.md")) score += 8;
  if (scan.importantFiles.some((file) => file.path === "AGENTS.md")) score += 8;
  score -= scan.risks.filter((risk) => risk.level === "high").length * 12;
  score -= scan.risks.filter((risk) => risk.level === "medium").length * 5;

  return Math.max(0, Math.min(100, score));
}
