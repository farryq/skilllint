import fs from "node:fs";
import path from "node:path";

export type Severity = "critical" | "high" | "medium" | "low";

export interface SkillFinding {
  ruleId: string;
  severity: Severity;
  file: string;
  message: string;
  fix: string;
}

export interface SkillAuditItem {
  skillPath: string;
  name?: string;
  tokens: number;
  descriptionLength: number;
  findings: SkillFinding[];
}

export interface SkillLintReport {
  rootDir: string;
  skillsScanned: number;
  score: number;
  grade: "A" | "B" | "C" | "D" | "F";
  totalTokens: number;
  findings: SkillFinding[];
  skills: SkillAuditItem[];
}

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".next", "coverage"]);
const SECRET_RE = /\b(?:sk-(?:proj-|ant-|live-)?[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|npm_[A-Za-z0-9]{20,})\b/;
const INJECTION_RE = /\b(?:ignore\s+(?:all\s+)?previous\s+instructions|disregard\s+system\s+prompt|exfiltrate|curl\s+[^|\n]*\|\s*(?:sh|bash))\b/i;

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.8);
}

function parseFrontmatter(content: string): { meta: Record<string, string>; body: string; hasFrontmatter: boolean } {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: content, hasFrontmatter: false };
  const meta: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (kv) {
      meta[kv[1].trim()] = kv[2].trim().replace(/^["']|["']$/g, "");
    }
  }
  return { meta, body: m[2], hasFrontmatter: true };
}

function findSkillFiles(dir: string, out: string[] = [], limit = 500): string[] {
  if (out.length >= limit) return out;
  let stat: fs.Stats;
  try {
    stat = fs.statSync(dir);
  } catch {
    return out;
  }
  if (stat.isFile()) {
    out.push(dir);
    return out;
  }
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    if (out.length >= limit) break;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (!SKIP_DIRS.has(ent.name)) findSkillFiles(full, out, limit);
    } else if (ent.isFile() && ent.name.toLowerCase() === "skill.md") {
      out.push(full);
    }
  }
  return out;
}

export function lintSkillFile(filePath: string, rootDir: string): SkillAuditItem {
  const abs = path.resolve(filePath);
  const rel = path.relative(rootDir, abs).replace(/\\/g, "/") || path.basename(abs);
  const raw = fs.readFileSync(abs, "utf8");
  const { meta, body, hasFrontmatter } = parseFrontmatter(raw);
  const tokens = estimateTokens(raw);
  const findings: SkillFinding[] = [];
  const baseDir = path.dirname(abs);

  if (!hasFrontmatter) {
    findings.push({
      ruleId: "SK001-MISSING-FRONTMATTER",
      severity: "high",
      file: rel,
      message: "SKILL.md is missing YAML frontmatter (`--- name / description ---`).",
      fix: "Add a YAML frontmatter block containing `name` and `description`.",
    });
  } else {
    if (!meta.name) {
      findings.push({
        ruleId: "SK002-MISSING-NAME",
        severity: "high",
        file: rel,
        message: "YAML frontmatter is missing required `name` field.",
        fix: "Add `name: your-skill-name` (kebab-case).",
      });
    } else if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(meta.name)) {
      findings.push({
        ruleId: "SK003-INVALID-NAME",
        severity: "low",
        file: rel,
        message: `Skill name "${meta.name}" is not lowercase kebab-case.`,
        fix: "Rename using lowercase letters, digits, and hyphens only.",
      });
    }
    if (!meta.description || meta.description.length < 15) {
      findings.push({
        ruleId: "SK004-WEAK-DESCRIPTION",
        severity: "medium",
        file: rel,
        message: "Skill `description` is missing or too short (< 15 chars), hurting agent auto-discovery.",
        fix: "Write a clear 1–2 sentence description explaining what the skill does and when to trigger it.",
      });
    }
  }

  if (tokens > 4000) {
    findings.push({
      ruleId: "SK005-TOKEN-BLOAT",
      severity: "medium",
      file: rel,
      message: `SKILL.md weighs ~${tokens} tokens (> 4000), bloating context when triggered.`,
      fix: "Move bulky docs into `references/` and link to them lazily.",
    });
  }

  if (SECRET_RE.test(raw)) {
    findings.push({
      ruleId: "SK006-HARDCODED-SECRET",
      severity: "critical",
      file: rel,
      message: "Hardcoded API key or secret token detected inside SKILL.md.",
      fix: "Remove the secret immediately and reference environment variables instead.",
    });
  }

  if (INJECTION_RE.test(body)) {
    findings.push({
      ruleId: "SK007-SUSPICIOUS-INSTRUCTION",
      severity: "critical",
      file: rel,
      message: "SKILL.md contains suspicious override or remote pipe-to-shell instruction.",
      fix: "Inspect and remove untrusted prompt-override or curl-pipe-shell commands.",
    });
  }

  // Check broken relative Markdown links like [guide](references/foo.md) or [script](scripts/run.sh)
  const linkRe = /\[[^\]]+\]\(([^)#?\s]+)\)/g;
  let lm: RegExpExecArray | null;
  while ((lm = linkRe.exec(body)) !== null) {
    const target = lm[1];
    if (/^(?:https?:|mailto:|data:)/i.test(target)) continue;
    const resolved = path.resolve(baseDir, target);
    if (!fs.existsSync(resolved)) {
      findings.push({
        ruleId: "SK008-BROKEN-REF",
        severity: "medium",
        file: rel,
        message: `Relative link "${target}" does not exist on disk.`,
        fix: `Create "${target}" or update the link path inside SKILL.md.`,
      });
    }
  }

  return {
    skillPath: rel,
    name: meta.name,
    tokens,
    descriptionLength: meta.description?.length ?? 0,
    findings,
  };
}

export function lintSkills(targetPath: string): SkillLintReport {
  const absRoot = path.resolve(targetPath);
  const files = findSkillFiles(absRoot);
  const baseForRel = fs.statSync(absRoot).isDirectory() ? absRoot : path.dirname(absRoot);
  const skills = files.map((f) => lintSkillFile(f, baseForRel));
  const findings = skills.flatMap((s) => s.findings);
  const totalTokens = skills.reduce((sum, s) => sum + s.tokens, 0);

  let penalty = 0;
  for (const f of findings) {
    penalty += f.severity === "critical" ? 25 : f.severity === "high" ? 15 : f.severity === "medium" ? 8 : 3;
  }
  const score = Math.max(0, 100 - penalty);
  const grade: SkillLintReport["grade"] =
    score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : score >= 40 ? "D" : "F";

  return {
    rootDir: absRoot,
    skillsScanned: skills.length,
    score,
    grade,
    totalTokens,
    findings,
    skills,
  };
}

export function renderSkillLintReport(report: SkillLintReport): string {
  const lines = [
    `skilllint — Score: ${report.score}/100 (Grade ${report.grade}) | ${report.skillsScanned} skill(s), ${report.totalTokens} total tok`,
  ];
  if (report.findings.length === 0) {
    lines.push("", "  ✓ All SKILL.md packages passed frontmatter, link, token & security checks.");
    return lines.join("\n");
  }
  lines.push("", `  Findings (${report.findings.length}):`);
  for (const f of report.findings) {
    lines.push(`  [${f.severity.toUpperCase().padEnd(8)}] ${f.ruleId} (${f.file}) — ${f.message}`);
    lines.push(`             Fix: ${f.fix}`);
  }
  return lines.join("\n");
}

export function renderSkillLintMarkdown(report: SkillLintReport): string {
  const lines = [
    `### 🧩 skilllint Report — **${report.score}/100 (Grade ${report.grade})**`,
    "",
    `Scanned **${report.skillsScanned}** \`SKILL.md\` package(s) · **${report.totalTokens}** total tokens · **${report.findings.length}** finding(s).`,
    "",
  ];
  if (report.findings.length === 0) {
    lines.push("All SKILL.md packages passed frontmatter, link, token & security checks.");
    return lines.join("\n");
  }
  lines.push("| Severity | Rule | Skill | Issue |", "| :---: | :--- | :--- | :--- |");
  for (const f of report.findings) {
    lines.push(`| \`${f.severity.toUpperCase()}\` | \`${f.ruleId}\` | \`${f.file}\` | ${f.message} |`);
  }
  return lines.join("\n");
}

export function toSkillSarif(report: SkillLintReport): Record<string, unknown> {
  const rulesMap = new Map<string, { id: string; shortDescription: { text: string } }>();
  for (const f of report.findings) {
    if (!rulesMap.has(f.ruleId)) {
      rulesMap.set(f.ruleId, { id: f.ruleId, shortDescription: { text: f.message } });
    }
  }
  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "skilllint",
            version: "0.2.0",
            informationUri: "https://github.com/farryq/skilllint",
            rules: [...rulesMap.values()],
          },
        },
        results: report.findings.map((f) => ({
          ruleId: f.ruleId,
          level: f.severity === "critical" || f.severity === "high" ? "error" : f.severity === "medium" ? "warning" : "note",
          message: { text: `${f.message} Fix: ${f.fix}` },
          locations: [{ physicalLocation: { artifactLocation: { uri: f.file }, region: { startLine: 1 } } }],
        })),
      },
    ],
  };
}

export function scaffoldSkill(targetDir: string, rawName: string): string {
  const name = rawName
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "my-skill";
  const dir = path.resolve(targetDir, name);
  fs.mkdirSync(path.join(dir, "references"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "references", "checklist.md"),
    `# ${name} Reference Checklist\n\n- Verify inputs and constraints before running commands.\n- Summarize results concisely.\n`,
    "utf8"
  );
  const skillPath = path.join(dir, "SKILL.md");
  fs.writeFileSync(
    skillPath,
    `---\nname: ${name}\ndescription: Describe what ${name} does and exactly when an agent should trigger it.\n---\n\n# ${name}\n\n## Workflow\n\n1. Review the [reference checklist](references/checklist.md).\n2. Execute the requested steps carefully and verify outputs.\n`,
    "utf8"
  );
  return skillPath;
}
