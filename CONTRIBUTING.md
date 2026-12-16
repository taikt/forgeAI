# Contributing to FreeModel Picker

Thanks for your interest in contributing! This guide covers how to set up the project, the conventions we follow, and how to submit a great pull request.

## Table of Contents

- [Code of Conduct](#code-of-conduct)
- [Getting Started](#getting-started)
- [Project Structure](#project-structure)
- [Development Workflow](#development-workflow)
- [Coding Conventions](#coding-conventions)
- [Commit Messages](#commit-messages)
- [Pull Request Process](#pull-request-process)
- [Reporting Bugs](#reporting-bugs)
- [Requesting Features](#requesting-features)

## Code of Conduct

Be respectful and constructive. Harassment, discriminatory language, or hostile behavior will not be tolerated. By participating, you agree to keep every discussion civil and focused on the project.

## Getting Started

1. **Fork** the repository and clone your fork:

   ```bash
   git clone git@github.com:<your-username>/free-llm-picker.git
   cd free-llm-picker
   ```

2. **Create a branch** for your change:

   ```bash
   git switch -c feat/short-description
   ```

3. **Install dependencies and build**:

   ```bash
   npm install
   npm run compile
   ```

4. **Run the extension** — open the folder in VS Code and press **F5** to launch the Extension Development Host. Use **FreeModel Picker: Show Logs** to inspect the Output channel.

5. **Verify your change** before opening a pull request (see [Development Workflow](#development-workflow)).

## Project Structure

| Directory | Purpose |
|---|---|
| `src/extension.ts` | Extension activation and commands |
| `src/provider.ts` | Language Model Chat Provider and tool filtering |
| `src/client.ts` | OpenAI-compatible streaming HTTP client |
| `src/auto-llm` | Model discovery, probing, registry, secrets |
| `src/context` | Context strategies, summarization, task tracker |
| `src/mcp` | MCP image-analysis tools |
| `src/convert` | Message conversion and context compression |
| `design` | Feature design notes |
| `doc` | Development workflow docs |
| `docs` | Localized READMEs and social preview |

## Development Workflow

- Keep changes small and focused; one logical change per pull request.
- Never dev directly on `main` — use a feature branch.
- Run the TypeScript build before pushing.
- Update documentation and `CHANGELOG.md` when behavior changes.

### Checks

```bash
npm run compile          # TypeScript type-check + build to out/
npm run package          # production bundle + VSIX (optional smoke test)
```

## Coding Conventions

- Write clear, self-documenting TypeScript and keep functions small.
- Follow the existing module layout and import style (`.js` extensions in imports).
- Keep secrets out of the codebase — use VS Code SecretStorage or settings.
- Do not commit `.env`, `.vsix`, `out/`, or `node_modules/` (see `.gitignore`).
- Use clear log messages through the existing output channel logger.

## Commit Messages

Use [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<scope>): <short summary>
```

Common types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `perf`.

Examples:

```
feat(auto-llm): add Cloudflare Workers AI provider
fix(provider): handle empty tool list in basic mode
docs(readme): add multi-language links
```

## Pull Request Process

1. Make sure your branch is up to date with `main`.
2. Verify `npm run compile` passes with no errors.
3. Fill in the pull request template: what changed, why, and how it was tested.
4. Link related issues (e.g. `Closes #12`).
5. Be responsive to review feedback. Maintainers may request changes or ask questions.
6. A maintainer will merge once the PR is approved.

## Reporting Bugs

Open an issue with:

- A clear, descriptive title
- Steps to reproduce
- Expected vs. actual behavior
- Environment (OS, VS Code version, extension version, LLM provider/model)
- Logs from **FreeModel Picker: Show Logs**

Please search existing issues first to avoid duplicates.

## Requesting Features

Open an issue describing:

- The problem you're trying to solve
- Your proposed solution
- Any alternatives you considered

For larger changes, discuss the approach in an issue before writing code so we can align early.

---

Thanks for helping make FreeModel Picker better!
