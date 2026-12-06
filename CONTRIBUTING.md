# Contributing

Bug reports and pull requests are welcome.

## Setup

You need Node.js 24 or newer. The full app runs on Windows; on other systems the type check, the tests and the build work, but the app itself is untested there.

```sh
npm ci
npm run typecheck
npm test
npm run build
npm start          # build and open the app
```

## Pull requests

- Keep each pull request to one change, and say what it changes and why.
- Run `npm run typecheck`, `npm test` and `npm run build` before you push. CI runs the same steps on Ubuntu and Windows.
- Changes to scanning, config handling or prompt building need a test in `test/`. Fixture folders live in `test/fixtures/`.
- Write UI text and docs in plain English.
- Explain any new dependency in the pull request. The app currently has no runtime dependencies besides Electron.

## Reporting bugs

Open an issue with your Windows version, the VS Code and Claude Code extension versions, what you expected and what happened. If your config is involved, include it with personal paths replaced.

For security problems, follow [SECURITY.md](SECURITY.md) instead of opening an issue.
