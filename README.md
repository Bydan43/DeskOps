<p align="center">
  <img src="media/design/logo.png" width="72" height="72" alt="">
</p>

<h1 align="center">DeskOps</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/opencode-deskops"><img src="https://img.shields.io/npm/v/opencode-deskops?labelColor=26334b&amp;color=008672" alt="npm"></a>
  <a href="https://www.npmjs.com/package/opencode-deskops"><img src="https://img.shields.io/npm/dm/opencode-deskops?labelColor=26334b&amp;color=3069a4" alt="Downloads/month"></a>
  <a href="https://github.com/Bydan43/DeskOps/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Bydan43/DeskOps/ci.yml?labelColor=26334b" alt="CI"></a>
  <a href="https://github.com/Bydan43/DeskOps/releases/latest"><img src="https://img.shields.io/github/v/release/Bydan43/DeskOps?labelColor=26334b&amp;color=6757aa" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Bydan43/DeskOps?labelColor=26334b&amp;color=976000" alt="Code license"></a>
</p>

<p align="center">
  <strong>A live pixel office for your OpenCode sessions.</strong><br>
  See who's working, who needs an answer, and which run failed.
</p>

<p align="center">
  <strong>English</strong> · <a href="README.ru.md">Русский</a><br>
  <strong>OpenCode Desktop and CLI 2.x</strong> · <a href="#installation">Install via npm</a>
</p>

[![DeskOps demo: 11 working, two waiting, one failed run and two on break](media/video/preview-en.gif)](media/video/deskops-en.mp4)

<p align="center">
  <a href="media/video/deskops-en.mp4"><strong>Watch the 24-second tour</strong></a> ·
  <a href="media/screenshots/en/office.png">Full-size screenshot</a>
</p>

Look at the bottom-left room. **QA** has a yellow `?` and **SRE** has a red `!`. QA needs permission to run tests. SRE stopped after a timeout. You can see both without switching tabs.

DeskOps maps one OpenCode session tree to a read-only office. The root session is **Lead**. Up to **16 teammates** get their own desks, one for each child session, including nested work. Each keeps the same number, appearance and seat across tool calls. The counters at the top exclude Lead.

## Table of contents

- [Installation](#installation)
  - [Install via npm](#install-via-npm)
  - [OpenCode CLI](#opencode-cli)
  - [OpenCode Desktop](#opencode-desktop)
- [What needs your attention?](#what-needs-your-attention)
- [Features](#features)
  - [Make it fit your screen](#make-it-fit-your-screen)
- [Local and read-only](#local-and-read-only)
- [For developers](#for-developers)
  - [Browser demo](#browser-demo)
  - [Build from source](#build-from-source)
  - [Connect the browser to a local session](#connect-the-browser-to-a-local-session)
  - [Tests](#tests)
  - [Packaging and release](#packaging-and-release)
- [Contributing and security](#contributing-and-security)
- [License](#license)

## Installation

The **v0.2.0** build supports **OpenCode Desktop** (GUI contract `1.22`) and **interactive OpenCode CLI** in one package. The CLI needs a local OpenCode service and a browser. Use OpenCode `2.6.7` on Windows 11. Until the CLI release is published, [build from source](#build-from-source).

### Install via npm

```sh
opencode plugin add opencode-deskops@latest
```

This command registers the plugin for both Desktop and CLI. No additional configuration is required. `@latest` enables automatic updates.

### OpenCode CLI

Open a local session in `opencode`. The office opens automatically in your browser and follows the current session. If you close the tab, run `/deskops` to reopen it.

<details>
<summary>Optional CLI settings</summary>

To open the browser only on `/deskops`, set `autoOpen` to `false` in the existing DeskOps entry in `~/.config/opencode/opencode.json`. Keep the other entries in `plugins`:

```json
{
  "plugins": [
    {
      "package": "opencode-deskops@latest",
      "options": {
        "autoOpen": false,
        "port": 5180,
        "autoPort": true,
        "followSession": true
      }
    }
  ]
}
```

`autoPort` allows a free port when the requested one is busy. With `followSession: false`, use `/deskops` to switch trees. Closing the tab ends observation. Exiting the CLI releases the port.

</details>

### OpenCode Desktop

1. Review the **windows** and **embeds** permissions in Desktop and approve them if you trust the plugin.
2. The office opens automatically. Open a local session. Click **`>_`** in the title bar to reopen the office. **Settings → General → Open the office when Desktop starts** is independent of CLI settings.
3. Follow the active tab or pin a session tree. You can move the office to a second screen. Select a teammate and choose **Open session** to respond in OpenCode.

The interface follows your browser or Desktop language. Switch between English and Russian in **Settings → General → Interface language**.

## What needs your attention?

| Check the queue | Compare activity |
| :--- | :--- |
| [![Queue with an SRE failure, a QA permission request and a Frontend question](media/screenshots/en/alerts.png)](media/screenshots/en/alerts.png) | [![Two-hour timeline for Lead and 16 teammates](media/screenshots/en/activity.png)](media/screenshots/en/activity.png) |
| Failed runs come first, followed by open questions, permission requests and long tool calls. Resolved requests disappear. | Compare up to two hours of observed activity. Gaps stay visible when the connection drops. |

An hourglass marks a long call. It may still be making progress. A failed step stays in the log during a retry; the red `!` appears only when the run stops with an error.

<details>
<summary><strong>Follow a task from Lead to Review to Security</strong></summary>

Select **Review** and turn on the delegation overlay. The blue arrow shows who assigned the task. The mint arrow points to **Security**, where Review delegated part of the work. Press `Esc` to return to the whole office.

![Delegation map highlighting Lead, Review and Security](media/screenshots/en/links.png)

</details>

## Features

| View | What you can do |
| --- | --- |
| **Office** | Filter by working, waiting, failed or idle. Hover over a name for the current operation, elapsed time and number of parallel calls. Find off-site teammates in the roster. |
| **Session card** | Inspect the role, session ID, current run, outcome, retries, input and output tokens, context usage and estimated cost. Check up to 100 filtered file names and change types for the last request. |
| **Hierarchy** | Trace a task through nested sessions, jump to the person who assigned it, and distinguish repeated names by number. Lead can change roles without creating a second desk. |
| **Activity** | Compare states over 15 or 30 minutes, one hour or two hours. Hover over a minute to see calls and failures. Inspect tool usage, token totals and the cost reported by OpenCode. |
| **Log** | Review the last 50 actions per person or the latest 50 across the office. Repeated actions are grouped. A call stays a single entry as its result arrives. |
| **Notifications** | Choose alerts for questions, permissions, failed runs, long operations and lost connections. Set wait times and context thresholds. Sound is off by default. |
| **Connection** | Check the status dot and last update. A disconnect freezes the last known state. DeskOps checks a fresh snapshot on reconnect and marks gaps in the timeline. |

### Make it fit your screen

- **Navigate:** click a name or use `←` / `→`. Open details from the bottom panel. Drag to pan, zoom with the wheel or `+` / `−`, and press `0` to fit the office. `Esc` closes the current view.
- **Display:** choose 15 or 30 FPS, compact labels and delegation arrows. Rendering pauses in a hidden browser tab. Lighting follows local time or stays on morning, day, evening or night.
- **Breaks:** by default, idle teammates can get coffee after 30 seconds, visit the lounge after two minutes and leave by elevator after 15 minutes. A new task, question or error brings them back. Lead can take breaks but stays on site.
- **Office life:** the server rack reflects activity. Teammates chat or play table football. Eva the dachshund visits desks and naps by the wall. Adjust break timers, animations and Eva in **Settings → Behavior**. Movement never changes a session's status.

## Local and read-only

DeskOps observes sessions. It cannot run commands, approve requests or cancel work. Closing the office leaves sessions running. The web server listens on `127.0.0.1` only.

The office shows metadata such as session IDs, tool names and filtered file names. Prompts, command arguments, output, file contents and full paths stay out of the UI. Activity history lives in memory. Use the demo for public screenshots.

## For developers

Use **Node.js 24** and npm. Run these commands in PowerShell from the repository root. Start by installing the locked dependencies:

```powershell
npm ci
```

### Browser demo

Try the office with simulated sessions. **No OpenCode installation or credentials required.** All screenshots and footage on this page come from the demo.

```powershell
npm run dev
```

Open [a day at the office](http://127.0.0.1:5180/?demo=day). Click the bell, then **QA #10**. Try [all desks busy](http://127.0.0.1:5180/?demo=full), [a coffee break](http://127.0.0.1:5180/?demo=rest) or [a connection drop and recovery](http://127.0.0.1:5180/?demo=offline).

### Build from source

After `npm ci`, build from the repository root:

```powershell
npm run build
```

To try the CLI build once, use a separate PowerShell with OpenCode 2.6.7 on `PATH`. This temporarily replaces the CLI plugin list. Use a build you trust.

```powershell
$previous = $env:OPENCODE_CLI_CONFIG_CONTENT
try {
  $plugin = [uri] (Resolve-Path .\dist\deskops).Path
  $env:OPENCODE_CLI_CONFIG_CONTENT = @{plugins=@($plugin.AbsoluteUri)} | ConvertTo-Json -Compress
  opencode
} finally {
  $env:OPENCODE_CLI_CONFIG_CONTENT = $previous
}
```

To try Desktop, wait for active work to finish and exit Desktop completely. The following command trusts the specified plugin directory for one launch.

```powershell
& "$env:LOCALAPPDATA\Programs\ai.opencode.desktop\opencode-desktop.exe" --plugin-dir "$PWD\dist\deskops\gui"
```

### Connect the browser to a local session

With OpenCode running, stop the demo server with `Ctrl+C`. In the same PowerShell window, discover the local service address and start DeskOps:

```powershell
$env:OPENCODE_URL = node --input-type=module -e "import { Service } from '@opencode/client/service'; const s = await Service.discover(); if (s) console.log(new URL(s.url).origin)"
if ($env:OPENCODE_URL) { npm run dev } else { throw 'OpenCode service not found' }
```

Open [DeskOps](http://127.0.0.1:5180/) without a `?demo` parameter. Click **Demo** or **OpenCode** beside the logo, choose **OpenCode · choose a session**, then select a project and root ID. Check that the ID on Lead's card matches your session.

For repeat use, copy [`.env.example`](.env.example) to `.env` and set `OPENCODE_URL` there. Keep `.env` private.

### Tests

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npm run check:plugin
```

`check:plugin` tests the packaged plugin in Chrome with a simulated Desktop host. Stop the dev server and run `npm start` in a separate terminal before running `npm run check:ui` or `npm run check:perf`.

### Packaging and release

After a build, `npm run package:npm` creates the `.tgz` in `dist/`, tests an offline install and writes a SHA-256 checksum. [GitHub Actions](.github/workflows/ci.yml) packages both ZIP and npm archives. With npm Trusted Publishing configured, pushing a **protected** `vX.Y.Z` tag matching [the plugin version](gui/plugin.toml) publishes the tested tarball to npm and attaches both archives and their checksums to GitHub Releases.

## Contributing and security

Read the [contribution guide](.github/CONTRIBUTING.md) to reproduce an issue in the demo, test a fix or suggest a feature. For suspected vulnerabilities or exposure of private session data, follow the [private reporting instructions](.github/SECURITY.md).

## License

[MIT](LICENSE) covers the code and documentation text. Artwork, screenshots and videos are excluded. See [NOTICE](NOTICE) and the [OpenCode type declarations license](gui/LICENSE).
