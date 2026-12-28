# DeskOps for OpenCode Desktop and CLI

Follow a local session and its subtasks in a live pixel office. See who is
working, who needs a response and which run stopped with an error.

Use **OpenCode 2.6.7** on Windows 11. Desktop uses GUI contract `1.22`.
The interactive CLI uses your local OpenCode service and a browser.

## Install from npm

```sh
opencode plugin add opencode-deskops@latest
```

## Interactive CLI

Open a local session in `opencode`. The office opens automatically in your
browser and follows the current session. If you close the tab, run `/deskops`
to reopen it.

<details>
<summary>Optional CLI settings</summary>

To open the browser only on `/deskops`, set `autoOpen: false` in the
existing DeskOps entry in `~/.config/opencode/opencode.json`. Keep the
other entries in `plugins`:

```json
{
  "plugins": [
    {"package":"opencode-deskops@latest","options":{"autoOpen":false,"port":5180,"autoPort":true,"followSession":true}}
  ]
}
```

`autoPort` allows a free port if the requested one is busy. Set
`followSession` to `false` to switch session trees only on `/deskops`.

</details>

## Desktop

Review the **windows** and **embeds** permissions. The office opens
automatically. Use `>_` to reopen it. The office can follow the active
tab or stay pinned to a session tree. Toggle startup independently in
**Settings → General → Open the office when Desktop starts**.

Both integrations are bundled. No separate build or API key is required.

See `LICENSE` for code, `NOTICE` for artwork and `THIRD-PARTY.md` and
`OFL.txt` for bundled dependencies.
