# DeskOps for OpenCode Desktop

Follow a local session and its subtasks in a live pixel office. See who is
working, who needs a response and which run stopped with an error.

**Requires OpenCode Desktop 2.x** with GUI plugin contract `1.22`.
Tested with Desktop 2.6.7 on Windows 11.

## Install from npm

Run this command with the OpenCode CLI:

```sh
opencode plugin add opencode-deskops@latest
```

In OpenCode Desktop, review the **windows** and **embeds** permissions.
Open a local session and click the `>_` icon in the title bar. The office
can follow the active tab or stay pinned to a session tree.

The package includes the entire Desktop plugin. No separate server, build
step or API key is required.

See `LICENSE` for code, `NOTICE` for artwork and `THIRD-PARTY.md` and
`OFL.txt` for bundled dependencies.
