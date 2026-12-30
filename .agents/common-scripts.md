# Common scripts

Index of reusable commands for this repository. Agents: **read before inventing**; **add an index entry** when the same sequence would otherwise be regenerated.

This file is a **pointer index only** — no inline bash bodies. Put the real logic in:

- a `package.json` `scripts` entry (preferred when the repo has `package.json`; run with `vp run <name>`), or
- a standalone script file (e.g. `agents/scripts/<name>.sh`, or `.py` run with `uv run`).

## How to add an entry

1. Short title (what it does).
2. When to use (one line).
3. Pointer: the `package.json` script name or the script file path + invocation command (e.g. `vp run lint` / `uv run agents/scripts/check-shipping.py`).

---

## Examples (replace with real project commands)

### Install dependencies

When: clean clone or lockfile change.

Run: `vp install` (or a `package.json` script if one exists; `pnpm install` only if vite-plus does not cover it).

### Lint / test / build

When: before commit or PR on this repo.

Run: `package.json` scripts, e.g. `vp run test`, `vp run build`.

### Shipping check

After pushing main, verify desktop validation and installer uploads for HEAD with `bash agents/scripts/check-shipping.sh`.

<!-- Agents: add project-specific index entries below. Delete examples once real ones exist. -->

- Launch desktop after building — vp run start
- Validate model and marker in Electron — vp run test
- Bundle local renderer — vp run build

- Start Vite and Electron with style HMR and main process restart — vp run dev
- Validate privately supplied PMX and idle poses with temp/model.zip — vp run test:pmx
- Build a local macOS disk image — CSC_IDENTITY_AUTO_DISCOVERY=false vp run package:mac
- Build a Windows x64 installer — vp run package:win
