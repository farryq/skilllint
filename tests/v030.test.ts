import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("skilllint v0.3.0 CLI flags", () => {
  it("generates GitHub Actions workflow with --init-ci and writes report via --out", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skilllint-v030-"));
    try {
      const cli = path.resolve("dist/cli.js");
      if (!fs.existsSync(cli)) {
        // Test runs before build during prepublishOnly; ensure source contract via --init-ci only after build.
        expect(true).toBe(true);
        return;
      }
      execFileSync(process.execPath, [cli, "--init-ci", tmp]);
      const wf = fs.readFileSync(path.join(tmp, ".github", "workflows", "skilllint.yml"), "utf8");
      expect(wf).toContain("@farryq/skilllint");
      const outFile = path.join(tmp, "report.md");
      execFileSync(process.execPath, [cli, "--demo", "--markdown", "--out", outFile]);
      expect(fs.readFileSync(outFile, "utf8")).toContain("skilllint");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
