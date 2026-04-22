import type { AgentProfile, RepositoryScan } from "./types.js";
import { renderScanDigest } from "./scanner.js";

export function buildCompilerMessages(scan: RepositoryScan, profile: AgentProfile, budget: number) {
  return [
    {
      role: "system" as const,
      content:
        "You are a senior software engineer creating a context pack for AI coding agents. Return strict JSON only. No markdown fences. The JSON must match the requested schema exactly.",
    },
    {
      role: "user" as const,
      content: `Create an agent context pack for this repository.

Target agent profile: ${profile}
Token budget target for generated docs: ${budget}

Output JSON schema:
{
  "agentsMd": "Markdown for repository-root AGENTS.md",
  "agentBriefMd": "Markdown concise onboarding brief",
  "repoMapMd": "Markdown map of important folders/files and architecture",
  "commandsMd": "Markdown commands table/list with when to use each command",
  "riskNotesMd": "Markdown risks, files to avoid, safety notes, verification gaps",
  "firstTasksMd": "Markdown first useful tasks for a coding agent in this repo",
  "readinessScore": 0-100,
  "missingContext": ["short missing context item"],
  "criticNotes": "short critique of the generated context pack"
}

Rules:
- Be concrete. Mention exact files and commands when known.
- Do not invent frameworks, scripts, tests, env vars, or business claims.
- If something is unknown, say it is unknown and explain how an agent should verify it.
- AGENTS.md must be actionable, not marketing copy.
- Keep generated docs concise enough for coding agents.
- Warn against editing secrets, generated folders, lockfiles, migrations, auth, billing, or data-destructive code unless relevant.
- Prefer root-cause fixes and existing patterns.

Repository scan:
${renderScanDigest(scan)}`,
    },
  ];
}

export function buildCriticMessages(scan: RepositoryScan, profile: AgentProfile, packJson: string) {
  return [
    {
      role: "system" as const,
      content:
        "You are auditing an AI-agent context pack. Return strict JSON only. No markdown fences.",
    },
    {
      role: "user" as const,
      content: `Review this generated context pack for profile ${profile}. Improve it if it is vague, risky, or invents unsupported facts.

Return the same JSON schema:
{
  "agentsMd": "...",
  "agentBriefMd": "...",
  "repoMapMd": "...",
  "commandsMd": "...",
  "riskNotesMd": "...",
  "firstTasksMd": "...",
  "readinessScore": 0-100,
  "missingContext": ["..."],
  "criticNotes": "..."
}

Repository facts to preserve:
- filesScanned: ${scan.filesScanned}
- stack: ${scan.stack.map((item) => item.name).join(", ") || "unknown"}
- commands: ${scan.commands.map((command) => command.command).join(", ") || "none detected"}
- risks: ${scan.risks.map((risk) => risk.title).join(", ") || "none detected"}

Generated pack:
${packJson}`,
    },
  ];
}
