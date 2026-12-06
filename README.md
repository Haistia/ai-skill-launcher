# ai-skill-launcher

AI Skill Launcher is a desktop app for Windows that lists the Claude Code skills and subagents on your machine and opens Claude Code in VS Code with a prompt that uses the one you pick. The prompt is filled in but not sent: you read it in VS Code and press Enter yourself.

The app does not call a model API and needs no API key. The conversation runs in the Claude Code extension for VS Code, under the sign-in that extension already has.

This is an independent project. It is not made by, affiliated with or endorsed by Anthropic.

## What it does

- Scans the folders listed in a config file when it starts and when you press **Rescan**. Nothing is listed by hand: a new `SKILL.md` or subagent file shows up on the next scan.
- Shows the results as source > topic > skill. A source is one configured folder, and topics come from its subfolders. Search matches names, descriptions, topics and source labels. The first source also shows the skills you launched most recently.
- Builds a prompt from the skill and the task you type, based on the source's `kind`:

  | `kind` | Prompt |
  | --- | --- |
  | `slash` | `/<name> <task>` |
  | `subagent` | `Use the <name> subagent.`, then `Task: <task>` |
  | `read` | ``Read the skill file `<path>` and follow its instructions.``, then `Task: <task>` |

- **Open in VS Code** passes the prompt to Claude Code through the extension's link handler, `vscode://anthropic.claude-code/open?prompt=<URL-encoded prompt>`. The handler opens a new Claude Code tab with the prompt in the input box and does not submit it.
- The link opens in whichever VS Code window has focus. Skills in `<project>/.claude/skills` and `<project>/.claude/agents` only load inside that project, so for those the app first runs `code <project folder>`. VS Code brings the window that has the folder open to the front, or opens the folder. The app waits 1.5 seconds and then opens the link.
- To stay clear of the URL length limits Windows applies when it passes a link to a protocol handler, the app keeps the link under 1,800 characters. When it would be longer, the app copies the full prompt to the clipboard, and the link carries a one-line note that asks you to paste it.
- **Copy** puts the prompt on the clipboard and opens nothing.

## How folders are scanned

| `kind` | What counts as an entry | Topics |
| --- | --- | --- |
| `slash` | `<folder>/<name>/SKILL.md`, one level deep. This is the layout Claude Code loads skills from. | one topic |
| `subagent` | `*.md` files whose frontmatter has `name` and `description`, in the folder and up to three levels of subfolders. Claude Code also scans agent folders recursively. | the subfolder path |
| `read` | any folder that contains `SKILL.md`, up to three levels below the source folder | the folders between the source and the skill |

- The name comes from the frontmatter `name`; a skill without one uses its folder name. The summary is the first sentence of `description`. A skill without a description uses the first non-empty line of its body, which is also what Claude Code does.
- A folder that contains `SKILL.md` counts as one skill and is not searched further. Folders whose names start with a dot, and `node_modules` folders, are skipped.
- Under the source list, the app reports folders that do not exist, sources with nothing in them, subagent files that Claude Code would skip (a `name` without a `description`) and names used twice in one `slash` or `subagent` source.

## How it is built

Electron 45, React 19 and TypeScript 7. esbuild bundles the main process and the preload script, Vite builds the page, and Vitest runs the tests.

```text
src/main/config.ts     reads and checks the config file, expands ~ and relative paths, infers project folders
src/main/catalog.ts    frontmatter reader and folder scanner that build the source > topic > skill catalog
src/main/launch.ts     prompt templates, the vscode:// link and the clipboard fallback for long prompts
src/main/vscode.ts     finds VS Code's code.cmd and runs `code <folder>` through cmd.exe
src/main/main.ts       Electron main process: window, IPC handlers and the --self-test mode
src/main/preload.ts    the five calls the page can make, exposed as window.launcher
src/renderer/          React UI; Workshop.tsx holds the catalog, search and launch panel
scripts/build.mjs      compiles main and preload with esbuild and the page with Vite into out/
test/                  Vitest tests for config, catalog, launch and vscode; fixture folders in test/fixtures/
config.example.json    example configuration
```

The page runs with context isolation, the Chromium sandbox, no Node integration and a Content Security Policy that allows only the app's own scripts and styles. It can only use the five calls in `preload.ts`; file access and the hand-off to VS Code happen in the main process.

## Requirements

- Windows. The app is developed and tested on Windows 11; see [Limitations](#limitations) for other systems.
- Node.js 24 or newer and npm, to build from source.
- VS Code with the Claude Code extension installed and signed in.

## Install from source

```sh
git clone https://github.com/Haistia/ai-skill-launcher
cd ai-skill-launcher
npm ci
npm start
```

`npm start` compiles the app into `out/` and starts it with Electron. On the first start, the `electron` package downloads the Electron binary for your system and checks it against the checksums that ship with the package.

If Electron runs as plain Node instead of opening a window, check whether `ELECTRON_RUN_AS_NODE` is set in that terminal. VS Code sets it for its extension processes, and tools started by an extension can inherit it. Clear it (in PowerShell: `Remove-Item Env:ELECTRON_RUN_AS_NODE`) and start again.

## Build and test

| Command | What it does |
| --- | --- |
| `npm run typecheck` | type-checks `src/` and `test/` with `tsc` |
| `npm test` | runs the Vitest tests |
| `npm run build` | compiles into `out/` |
| `npm start` | builds, then runs the app |
| `npm run dist` | builds an unsigned Windows x64 NSIS installer into `dist/` with electron-builder |
| `npm run dist:dir` | the same, as an unpacked folder in `dist/win-unpacked/` |

CI (`.github/workflows/ci.yml`) runs `npm ci`, the type check, the tests and the build on Ubuntu and Windows. It does not package or sign anything.

### Self-test

`--self-test=<folder>` starts the real window without taking focus, opens the first topic and the first skill the way a person would, and writes `selftest.json` and two screenshots into the folder. The exit code is 0 when the page loaded, the catalog has at least one skill, the skill panel opened and the prompt preview is not empty. The run keeps its Chromium profile inside that folder. With the fixture config, in PowerShell:

```powershell
npm run build
$env:SKILL_LAUNCHER_CONFIG = "test/fixtures/config.json"
npx electron . --self-test=selftest-out
```

The packaged app takes the same flag: `& "dist\win-unpacked\AI Skill Launcher.exe" --self-test=selftest-out`.

## Configuration

The app reads `config.json` from its data folder, which is `%APPDATA%\AI Skill Launcher\config.json` on Windows. The environment variable `SKILL_LAUNCHER_CONFIG` points it at another file. **Edit sources** creates the file with the default sources if it does not exist and opens it in your default editor for `.json` files. Press **Rescan** after saving.

Without a config file, the app scans the defaults:

```json
{
  "sources": [
    { "label": "Personal skills", "path": "~/.claude/skills", "kind": "slash" },
    { "label": "Personal subagents", "path": "~/.claude/agents", "kind": "subagent" }
  ]
}
```

[`config.example.json`](config.example.json) adds a project and a skill library:

```json
{
  "sources": [
    { "label": "Personal skills", "path": "~/.claude/skills", "kind": "slash" },
    { "label": "Personal subagents", "path": "~/.claude/agents", "kind": "subagent" },
    { "label": "my-app", "path": "~/code/my-app/.claude/skills", "kind": "slash" },
    { "label": "my-app subagents", "path": "~/code/my-app/.claude/agents", "kind": "subagent" },
    { "label": "Team skill library", "path": "~/code/skill-library/skills", "kind": "read", "workspace": "~/code/skill-library" }
  ]
}
```

| Field | Required | Meaning |
| --- | --- | --- |
| `label` | yes | name shown in the source list |
| `path` | yes | folder to scan. `~` is your home folder; a relative path is resolved against the folder that holds the config file |
| `kind` | yes | `slash`, `subagent` or `read`; decides how the prompt invokes the skill |
| `workspace` | no | folder VS Code must have open for these skills to load. Leave it out to infer it, or set it to `null` for any window |

When `workspace` is left out, the app infers it from `path`: for `<project>/.claude/skills` and `<project>/.claude/agents` it is `<project>`, because Claude Code loads those only in that project. Other folders, including `~/.claude/skills` and `~/.claude/agents`, get no workspace, and their prompts go to whichever VS Code window has focus. For a `read` source with a workspace, the prompt names the skill file relative to the workspace when it opens in the project window, and by its full path otherwise.

Problems in the file, such as an unknown `kind`, a missing `label` or a misspelled field, are listed under the source list. If the file is not valid JSON, the app lists the error and scans the default sources.

## Limitations

- Windows only, in practice. Bringing a project window to the front uses VS Code's `code.cmd` from the default per-user or system-wide install folder and runs it through `cmd.exe`. On macOS and Linux that step is skipped and the link goes to the window that has focus. Nothing has been tested on those systems, and the packaging config only builds a Windows installer.
- VS Code stable only. VS Code Insiders and other editors register different link schemes.
- Not scanned: plugin skills, managed (enterprise) skills and `.claude/commands` files.
- The app does not check whether the target window actually has a given skill or subagent loaded.
- The wait after `code <folder>` is a fixed 1.5 seconds. If VS Code needs longer to bring the window forward, the link can open in the window that had focus before.
- Workspace folders whose path contains `"` or `%` are not passed to `cmd.exe`; for those, the link goes to the window that has focus.
- The installer is not code-signed, so Windows SmartScreen warns before it runs.
- The interface is in English only.

## Security

See [SECURITY.md](SECURITY.md) for how to report a problem and for what the app does and does not do.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT, see [LICENSE](LICENSE).

Built and maintained by Batuhan Erdal (BatuEnchant, https://batuenchant.com).
