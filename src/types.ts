export type AgentProfile = "codex" | "claude" | "cursor" | "generic";

export type ProviderName = "openrouter" | "ollama" | "openai-compatible" | "mock";

export type CompileOptions = {
  cwd: string;
  outDir: string;
  provider: ProviderName;
  model: string;
  apiKey?: string;
  baseUrl?: string;
  profile: AgentProfile;
  budget: number;
  dryRun: boolean;
  write: boolean;
  redact: boolean;
  critic: boolean;
  includeGlobs: string[];
};

export type ProjectCommand = {
  name: string;
  command: string;
  source: string;
  confidence: "high" | "medium" | "low";
};

export type StackSignal = {
  name: string;
  evidence: string[];
  confidence: "high" | "medium" | "low";
};

export type RiskNote = {
  level: "high" | "medium" | "low";
  title: string;
  detail: string;
  file?: string;
};

export type FileSummary = {
  path: string;
  bytes: number;
  language: string;
  tokens: number;
  reason: string;
  content?: string;
};

export type RepositoryScan = {
  root: string;
  generatedAt: string;
  filesScanned: number;
  filesIncluded: number;
  totalBytes: number;
  estimatedTokens: number;
  tree: string;
  packageManager?: string;
  stack: StackSignal[];
  commands: ProjectCommand[];
  risks: RiskNote[];
  importantFiles: FileSummary[];
  ignoredPatterns: string[];
};

export type ContextPack = {
  agentsMd: string;
  agentBriefMd: string;
  repoMapMd: string;
  commandsMd: string;
  riskNotesMd: string;
  firstTasksMd: string;
  readinessScore: number;
  missingContext: string[];
  criticNotes?: string;
};

export type TokenBudget = {
  budget: number;
  estimatedScanTokens: number;
  includedFiles: Array<{
    path: string;
    tokens: number;
    reason: string;
  }>;
};

export type Manifest = {
  tool: "agent-context-compiler";
  version: string;
  generatedAt: string;
  profile: AgentProfile;
  provider: ProviderName;
  model: string;
  readinessScore: number;
  outputs: string[];
};
