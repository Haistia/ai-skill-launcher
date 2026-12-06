# Security

## Reporting a vulnerability

Please report security problems privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue for a security problem. Describe what you found, how to reproduce it and which commit you tested.

Only the latest code on the default branch is supported. There are no older release lines that receive fixes.

## What the app does and does not do

- It reads the config file and the files under the configured folders. From those files it shows frontmatter fields and, for skills without a description, the first line of the body. It never runs anything they contain.
- Its own code makes no network requests, stores no credentials and has no telemetry. The Claude Code conversation happens in VS Code, not in this app.
- It takes two kinds of action outside itself, both from the main process. It opens `vscode://anthropic.claude-code/open?prompt=...` links, with the prompt URL-encoded. On Windows it runs `cmd.exe /d /s /c ""<code.cmd>" "<workspace folder>""` for a workspace folder from the catalog; paths that contain `"` or `%` are refused.
- It sends nothing to Claude. Claude Code puts the prompt in its input box and waits for you to press Enter.
- The page runs with context isolation, the Chromium sandbox, no Node integration and a Content Security Policy that allows only the app's own scripts and styles. Navigation away from the app is blocked and new windows are denied; only `https://` links are passed to the default browser.

## Trust boundaries

- The config file is trusted input. Whoever can edit it decides which folders are scanned and which folders the app asks VS Code to open.
- Skills and subagents are instructions for Claude. The app shows a skill's description but does not inspect what the skill asks Claude to do. Add only sources you trust, and read the prompt and the skill before you press Enter in Claude Code.
- The data folder (`%APPDATA%\AI Skill Launcher`) holds the config file and Chromium's profile for the app. Its local storage keeps the IDs of the skills you launched most recently.
