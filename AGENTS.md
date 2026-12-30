# Agent guide

English only for agent-facing docs in this repository. Prefer this file, then `CONTRIBUTING.md` / README, over invented process.

This repo was set up as a **personal / push-owned** project. The short continue skill is already installed; agents must not re-judge personal vs foreign at runtime.

## Angle controls

All current and future degree fields must round editable values to one decimal place and display exactly one decimal, including trailing zeros. Use the shared helpers in `apps/desktop/angles.ts`. Preserve full precision for device measurements and internal geometry.

## Indexed rules

Read and follow these when relevant (plain Markdown under `.agents/rules/`):

| Rule | Path | When |
| --- | --- | --- |
| Project best practices | [.agents/rules/project-best-practices.md](.agents/rules/project-best-practices.md) | Creating/changing projects |
| Code principles | [.agents/rules/code-principles.md](.agents/rules/code-principles.md) | Writing code |
| Git checkout layout | [.agents/rules/git-checkout-layout.md](.agents/rules/git-checkout-layout.md) | Cloning / parallel tasks |
| No Chrome Dev for debugging | [.agents/rules/no-chrome-dev-for-debugging.md](.agents/rules/no-chrome-dev-for-debugging.md) | Browser automation |
| Frontend design | [.agents/rules/frontend-design.md](.agents/rules/frontend-design.md) | UI / landing design |
| Visual acceptance | [.agents/rules/visual-acceptance.md](.agents/rules/visual-acceptance.md) | UI work / visual checks |
| GitHub repos default private | [.agents/rules/github-repos-default-private.md](.agents/rules/github-repos-default-private.md) | Creating GitHub repos |

## Local checkout layout

Follow the indexed rule [.agents/rules/git-checkout-layout.md](.agents/rules/git-checkout-layout.md). Summary: checkouts live under `~/projects/<category>/<repo>.worktrees/` with `main` plus branch-named worktrees and a sibling `<repo>.code-workspace`.

**One task → one worktree.** Do not `git checkout -b` on the busy `main` checkout for a parallel task.

## Temp directory

`temp/` is gitignored. Use it for local drafts (PR/issue text, scratch files). Never `git add` it.

## Continue workflow

Project skill: `.agents/skills/continue/SKILL.md` (personal short variant, chosen at repo setup).

Phases: **Develop and push → Merge**. Creating the feature worktree is part of Develop and push — begin implementation in the same invocation. **No PRs** — Merge squash-merges the feature branch into the default branch with git and pushes. If the repo has frontend, verifies deploy via `agents/scripts/check-shipping` (created on first Merge, reused after); then **always** cleans the development branch (remote, local, worktree, workspace). Prefer this file over any global continue skill.

## Common scripts catalog

[`.agents/common-scripts.md`](.agents/common-scripts.md) is an **index only**: it lists each reusable command's title, when to use it, and the command or script path to run. Do not paste inline bash bodies there.

When you repeatedly need the same command sequence:

1. Make it runnable: add a `package.json` script (preferred when the repo has `package.json`, run via `vp run <name>`) or add a standalone script file (e.g. `agents/scripts/<name>.sh` or `.py` run with `uv run`).
2. Add one index entry in `.agents/common-scripts.md` pointing at that script or command.
3. Reuse it from the catalog instead of regenerating commands in chat.

## Tests

Optimize toward a small, meaningful suite:

- Cover behavior that can regress; skip duplicates of the same assertion path.
- When editing tests, remove obsolete or unnecessary cases in the same change when safe.
- Do not add tests that only mirror implementation details with no failure signal.

## Visual design plan (GUI)

If this repo has (or will have) a GUI application — website, Android, iOS, desktop, or similar — maintain [`docs/visual-design-plan.md`](docs/visual-design-plan.md).

- Treat it as the living visible design plan (layout, type, color, motion, key screens).
- After meaningful UI work, update the plan in the same effort so it stays accurate.
- Refine weak or outdated sections when you notice them — the plan should iterate itself through normal agent work.

## GitHub Actions

Do **not** run workflows on development / feature branches by default. Limit `push` / `pull_request` triggers (or job `if:` gates) to the default branch (`main`) unless the user explicitly asks for broader CI.

## Auto-iterate this guide

Agents may update this file and the linked agent docs when process gaps appear (missing script entries, stale design notes, wrong CI filters). Keep changes concise and English-only. Do not commit unless the user asks. Do not replace the continue skill with the foreign variant unless the user asks to re-run new-repo-setup.

Use ES modules for all project JavaScript and TypeScript, including Electron and test tools.
