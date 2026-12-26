# Contributing to DeskOps

Start with the [browser demo](../README.md#browser-demo). It runs with simulated sessions, so you can reproduce a bug and share a screenshot without connecting to a private project.

## Report a problem or propose a change

Search existing issues first. Choose **Bug report** for a reproducible problem or **Feature request** to describe a workflow that could be easier. For security or privacy issues, follow the [private reporting instructions](SECURITY.md).

For a display bug, include the window size, display scaling and interface language. For a wrong status, describe the sequence of events and the expected state. For example: “Two calls started. One finished. The teammate went idle while the second call was still running.”

## Make a change

Use Node.js 24 and npm. From the repository root, run:

```powershell
npm ci
npm run dev
```

Open [the demo](http://127.0.0.1:5180/?demo=day). Keep each pull request focused on one change.

- Keep observation read-only. Never send prompts, command arguments, output or full paths to the UI.
- Change session state in the shared model. Animation timing must not decide whether a session is idle, waiting or failed.
- Update both [English](../src/web/i18n/en.json) and [Russian](../src/web/i18n/ru.json) strings when changing the interface. Keep the two README files in sync.
- Add a regression test for a bug fix. Use synthetic data for fixtures and screenshots.

## Check your work

Stop the dev server with `Ctrl+C` before building.

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

For UI changes, run `npm start` in one terminal and `npm run check:ui` in another. For Desktop integration, run `npm run check:plugin` after the build. Both checks use Chrome by default. The plugin check simulates the Desktop host; mention separately if you tested in OpenCode Desktop.

Describe the user-visible result, the checks you ran and anything you could not verify. Keep generated builds, local configuration and test captures out of the pull request. See [NOTICE](../NOTICE) before contributing artwork.
