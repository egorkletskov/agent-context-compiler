# Agent Context Compiler

AI-first CLI that compiles messy repositories into context packs for coding agents.

Most coding agents do better when the repository gives them clear operating instructions, commands, risks, and a compact architecture brief. Agent Context Compiler scans a repo, sends a structured digest to an LLM, and writes a ready-to-use `.agent-context/` pack.

## Output

```text
.agent-context/
  AGENTS.md
  agent-brief.md
  repo-map.md
  commands.md
  risk-notes.md
  first-tasks.md
  token-budget.json
  manifest.json
```

## Quick Start

```bash
npm install
npm run build

OPENROUTER_API_KEY=sk-or-... node dist/cli.js compile . \
  --provider openrouter \
  --model openai/gpt-5.4-mini \
  --critic
```

Local Ollama:

```bash
ollama pull qwen3:8b
node dist/cli.js compile . --provider ollama --model qwen3:8b
```

For deterministic tests and demos:

```bash
node dist/cli.js compile tests/fixtures/next-mini --provider mock
```

## Commands

```bash
acc compile [repo]   # generate the context pack
acc doctor [repo]    # scan-only readiness report
acc scan [repo]      # JSON scan output
```

Useful flags:

```bash
--out <dir>              Output directory, default .agent-context
--provider <name>        openrouter | ollama | openai-compatible | mock
--model <id>             Model id
--api-key <key>          Provider API key
--base-url <url>         OpenAI-compatible base URL
--profile <name>         codex | claude | cursor | generic
--budget <tokens>        Target context budget, default 12000
--critic                 Run a second AI critique pass
--dry-run                Do not write files, print manifest
--no-redact              Disable local secret redaction
```

## What It Does

- Detects stack signals such as Next.js, TypeScript, Python, FastAPI, Docker, Prisma, Vercel, and Cloudflare Workers.
- Extracts likely verification commands from `package.json`, Python project files, Makefiles, and Compose files.
- Builds a compact file tree and selected important file excerpts.
- Redacts obvious API keys and env-style secrets before sending context to a model.
- Asks the model to generate actionable agent docs, not marketing copy.
- Optionally runs a critic pass to tighten risky or vague output.
- Produces a local readiness score, token budget, and manifest.

## Provider Strategy

OpenRouter, Ollama, and custom OpenAI-compatible endpoints use `/chat/completions`.

OpenRouter is the default because it makes it easy to test current frontier and open models with one key. Model availability changes by account and provider, so pass the exact model you want.

## Design Principle

This is not a repo packer. Repo packers dump files. Agent Context Compiler writes the operating context an agent needs before it starts editing:

- how to work in the repo;
- which commands verify changes;
- where risks are;
- which files matter first;
- what context is still missing.

## Development

```bash
npm install
npm run typecheck
npm run test
npm run build
```

## Example

```bash
node dist/cli.js doctor tests/fixtures/next-mini
```

Example output:

```text
Agent readiness: 78/100
Files scanned: 4
Stack: Node.js, TypeScript, React, Next.js
Commands:
- npm run dev (medium, package.json)
- npm run build (high, package.json)
- npm run lint (high, package.json)
- npm run test (high, package.json)
```
