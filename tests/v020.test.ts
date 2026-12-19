import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { lintSkills, renderSkillLintMarkdown, scaffoldSkill, toSkillSarif } from "../src/index.js";

describe("skilllint v0.2.0 — init scaffolder, Markdown & SARIF", () => {
  it("scaffolds a clean SKILL.md package that scores 100/100 Grade A", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skilllint-v020-"));
    try {
      const skillPath = scaffoldSkill(tmp, "Release Helper!");
      const report = lintSkills(path.dirname(skillPath));
      expect(report.score).toBe(100);
      expect(report.grade).toBe("A");
      expect(report.findings).toHaveLength(0);

      const md = renderSkillLintMarkdown(report);
      expect(md).toContain("100/100 (Grade A)");

      const sarif = toSkillSarif(report);
      expect(sarif.version).toBe("2.1.0");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
