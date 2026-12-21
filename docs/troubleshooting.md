# Troubleshooting

English | [繁體中文](troubleshooting.zh-TW.md)

Where to look:

- **`figloo-mcp doctor`**: run it in a terminal (`node apps/mcp/dist/index.js doctor`, or `node figloo-mcp-<version>.mjs doctor` with the release file). Before any agent session is involved, it checks Node.js, the config file and its pairing token, and who holds the port: nobody, a Figloo session (with its version and whether an extension is connected to it), an older Figloo that cannot hand over, or another program. It starts no server and takes the port from no one.
- **`get_status`**: ask the agent to call it. It reports the bridge, the extension connection, and each Figma tab's readiness with the reason, plus a `hint` with the next step. Each tab lists its `limitations`: what Figloo cannot do there, the tools that fail or do less, and what the user can do, as in the table below. When the server turned the extension away, it says why: which side to update, or that the pairing token does not match.
- **Toolbar icon and popup**: the tooltip and the popup show the same readiness and agent connection for the current tab. "Diagnostics" in the popup gives a report for a bug report, without file, page, or layer names.
- **Options page**: shows the connection state, the agent session Figloo serves, the last handover between sessions, and the last connection error.
- **Service worker console**: on `chrome://extensions` (or `arc://extensions`), click "service worker" on the Figloo card.
- **Server log**: the server writes one line per call to stderr, with counts, UI operations, and time, but no layer names and, for `list_comments`, no comment text, authors, or page names. To read it, run the server by hand in a terminal, for example `node apps/mcp/dist/index.js`, while no agent session runs one.

Tab limitations in `get_status`:

| Code | What it means | What to do |
|---|---|---|
| `UI_MINIMIZED` | Figma's UI is minimized, so the layers panel is not rendered. Every tool is affected. | Press Cmd+\ or click the button next to the file name. |
| `GUEST` | Not signed in to Figma, so layers cannot be selected: no selection, properties, exports, or snapshots, and screenshots of the whole page only. | Sign in to Figma in the browser that has the extension. |
| `EDIT_ACCESS` | With edit access Figma shows the Design panel, which Figloo does not read: no properties, snapshots, or exports. Layers and screenshots work. | Figloo targets view access; nothing helps in this file. |
| `UI_CHANGED` | Signed in, yet Figloo cannot find the right sidebar or the properties panel, so Figma may have changed its UI. | Reload the Figma tab; if that does not help, report it with the popup's Diagnostics. |
| `NO_KEYBOARD_TARGET` | Figma's canvas keyboard target is missing, so captures and snapshots cannot zoom. | Reload the Figma tab. |
| `NO_SCREEN_READER_MIRROR` | "Adapt content for screen readers" is off: `get_visual_neighbors` fails, screenshots crop by an estimate, snapshots cannot place most layers, and the view is not put back. | Turn it on under Main menu, Preferences, Accessibility settings. |
| `NOT_ENGLISH` | Figma's UI is in another language, and Figloo reads the panels by their English labels. | Switch Figma to English. |

Tool errors carry a `retry` field: `yes` means the same call can work as it is, perhaps after a moment; `after_user` means once the user did what the hint asks; `no` means the agent should do something else first, such as get a new context.

Common problems:

- Figma ignores clicks, scrolling, and keys for a moment: Figloo is working in the tab, so it locks the page until it is done, and after half a second a card says so. Press Stop or Esc on the card to cancel; Figloo puts back what it changed, and the tool returns `USER_INTERRUPTED`.
- `get_status` says `DISCONNECTED`: make sure the extension is loaded and paired, then check the options page. It shows the last connection error, for example a refused token, an unreachable port, or a protocol mismatch with the versions of both sides. `figloo-mcp doctor` tells whether a session holds the port and whether an extension is connected to it.
- The options page says `unpaired`: the token field is empty. Run the `pair` command again and paste the values.
- A tab is `DEGRADED` with "guest session": you are not signed in to Figma in that browser profile, so layers cannot be selected.
- A tab is `DEGRADED` with "Figma UI is minimized": the layers panel is not rendered while the UI is hidden. Press Cmd+\ or click the expand button next to the file name.
- A tab stays `LOADING` or becomes `INCOMPATIBLE` right after installing the extension: reload the Figma tab so the content script is injected.
- `export_asset` returns `EXPORT_BLOCKED`: Figma handed over no file and the browser started no download. If the browser blocked repeated downloads from figma.com, allow them in the site settings and retry.
- `export_asset` returns `LAYER_HIDDEN`: the layer, or a layer it is inside, is hidden in Figma, and Figma exports nothing for it, even from its own Export button.
- `export_asset` returns `EXPORT_PENDING`: the browser is waiting to save the fallback download, usually behind a Save dialog. Confirm it, or turn off asking where to save each file.
- `snapshot_layer` returns `complete: false`: the layer has more than one call can read in three minutes. Call it again with the same root until `complete` is true; `query_snapshot` answers `SNAPSHOT_INCOMPLETE` until then.
- `survey_frames` returns `complete: false`: the page has more frames than one call can walk in three minutes. Call it again with the same contextId and refs until `complete` is true; `survey_thumbnails` answers `SURVEY_INCOMPLETE` until then.
- `survey_thumbnails` returns frames in `remaining`: the call ran out of time, or `stoppedBy` says what ended it, such as the user pressing Stop. Call it again with those frames. Figma's view moves from frame to frame while it runs; the overlay turns invisible for each screenshot, so it never shows in them.
- After updating to 0.8.0, `get_status` reports `PROTOCOL_MISMATCH`: the extension and the MCP server must both be 0.8.0, since the bridge protocol is now 0.4.0. Reload the extension, and restart agent sessions started before the update: their servers still speak 0.3.0, and when one of them holds the port, the extension is refused and tries again a minute later.
- `list_comments` returns `COMMENTS_DISABLED`: reading comments is off by default, since comments are other people's words and names and go to your agent and its model provider. To turn it on, add `"comments": true` to `~/.figloo/config.json`; the next call reads the setting, so no restart is needed.
- `list_comments` returns `UI_NOT_READY`: a guest session has no Comments panel, so sign in to Figma; Figloo also reads the panel by its English labels, so with another UI language switch Figma to English. When the message says Figma may have changed its UI, reload the tab, and report it with the popup's Diagnostics if that does not help.
- After `list_comments`, a click on the canvas starts a new comment: Figma stayed in Comment mode, which the result names under what Figloo could not put back. Press V or pick the Move tool.
- After updating to 0.9.0, `get_status` reports `PROTOCOL_MISMATCH`: the bridge protocol is now 0.5.0, so the extension and the MCP server must both be 0.9; restart agent sessions started before the update.
- `snapshot_layer` returns `SUBTREE_TOO_LARGE`: the layer holds more than 2,000 layers. Snapshot one of the children the message lists instead.
- `snapshot_layer` fails after 60 seconds in Codex: raise `tool_timeout_sec`, see [Register the MCP server](installation.md#2-register-the-mcp-server-with-your-agent).
- A tool or `get_status` returns `BUSY` and names another session: Figloo is serving that session, which is working or used Figloo in the last 10 seconds. The message says about when it will be idle; then `get_status` or the tool takes Figloo over. Retry then, or finish the work there first.
- Right after taking Figloo over from another session, a tool returns `NOT_CONNECTED` with `retry: "yes"`: the extension is reconnecting to this session. It does within a few seconds. It can take up to a minute when the browser has put the extension to sleep, which it does when no agent session has been connected for a while, and with an extension from 0.9.0 or earlier, mostly when the port was held by a session running an older Figloo that the extension refused. Call the tool or `get_status` again.
- Sessions no longer watch the port: when the session holding Figloo exits, the port stays free until another session's tool or `get_status` needs Figma, and until then the extension shows that no agent is connected. Sessions that run Figloo 0.9.0 or earlier still take a free port within a few seconds; when one of them runs an older Figloo than the extension, the next tool or `get_status` of a newer session takes Figloo back from it once it is idle.
- `get_status` or a tool says the port is held by a session running an older Figloo: that session started Figloo 0.1.0, which cannot hand over. Restart that session, or close it.
- A tool says the session holding Figloo did not answer: that session's server is stuck. Close that session.
- With the plugin installed, no Figloo tools show up: the plugin could not download the server bundle for its version. `/plugin` lists the error; check that the GitHub release of that version has the `.mcpb` file and can be reached from your machine.
- The agent sees two sets of Figloo tools: a Figloo server registered by hand runs next to the plugin's. Remove it with `claude mcp remove figloo -s user`.
