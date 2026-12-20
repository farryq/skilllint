# skilllint

[![npm version](https://img.shields.io/npm/v/@farryq/skilllint.svg)](https://www.npmjs.com/package/@farryq/skilllint)
[![CI](https://github.com/farryq/skilllint/actions/workflows/ci.yml/badge.svg)](https://github.com/farryq/skilllint/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Zero-dependency **validator, token-weight profiler & security linter for AI Agent `SKILL.md` packages** — catches missing/weak YAML frontmatter, invalid kebab-case names, broken relative `references/`/`scripts/` links, token bloat, hardcoded secrets & prompt-injection overrides before loading third-party skills.

## Quick Start

```bash
# Lint all SKILL.md packages in the current repo
npx @farryq/skilllint . --ci --min-score 80

# Scaffold a clean Grade-A SKILL.md package
npx @farryq/skilllint init my-skill

# Export Markdown PR table or SARIF 2.1.0
npx @farryq/skilllint . --markdown
npx @farryq/skilllint . --sarif
```

## GitHub Actions

```yaml
- uses: farryq/skilllint@v0.4.0
  with:
    directory: .
    min-score: "80"
    markdown-summary: "true"
```

## License

MIT © farryq
