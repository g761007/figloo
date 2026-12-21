# Changelog

Notable changes to Figloo, newest first, for each version published as a [GitHub release](https://github.com/g761007/figloo/releases). The release pages also carry install steps and file checksums. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.9.1] - 2026-12-21

An agent session that sits idle no longer keeps Figloo from a new one: `get_status` takes Figloo over the way a Figma tool does, reports `BUSY` with about when a working session will be idle, and the extension reconnects within seconds. The bridge protocol is still 0.5.0, so a 0.9.0 server works with the 0.9.1 extension and the other way around. Restart agent sessions started before the update, since a 0.9.0 server still takes a free port within a few seconds.

### Changed

- `get_status` takes Figloo over from another agent session that has been idle for 10 seconds, the way a Figma tool does, waits for the extension, and lists fresh tabs with the real status. While that session is working, it reports the new status `BUSY` with the session's name and, in `bridge.holderIdleInMs`, about when it will be idle. Until now a session that did not hold Figloo always reported `DISCONNECTED` with the tabs the other session last saw, which agents often took as Figloo being unavailable.
- A session that does not hold Figloo no longer tries to take the port every 3 seconds. It takes it when one of its tools or `get_status` needs Figma, so the next session that needs Figma gets it, not whichever idle session tried first.
- A server whose bridge protocol is older than the extension's lets go of the port when the extension refuses it, and takes it again only for its own calls, so it no longer keeps a newer session from the extension.
- After taking the port, a call waits up to 12 seconds for the extension instead of 5, and a `NOT_CONNECTED` then says that the extension is on its way, with `retry: "yes"`, instead of asking the agent to involve the user. `BUSY` says about when the busy session will be idle, and `get_status` says after a takeover which session it took Figloo from, how long that session had been idle, and when its Figloo was older and had no extension connected.
- The extension tries to reach the MCP server at least every 3 seconds instead of backing off to 30 seconds, and retries 5 seconds after a protocol mismatch instead of 60, since another session's server may take the port meanwhile.
- The bridge checks the pairing token of a connection before anything else. A connection with a wrong token is refused and changes nothing `get_status` reports, so `get_status` no longer says that an extension offered a token the server does not accept; it says, as when no extension connected, to run `figloo-mcp pair` and paste the token and port into the extension. Any local program can offer a wrong token, and until now one could overwrite what `get_status` reported about the extension.
- Right after a session starts, `get_status` without the extension says that it may connect within a few seconds before saying how to pair it, and after a takeover it says that the extension can take up to a minute when the browser has put it to sleep.

### Fixed

- A server run from `apps/mcp/dist` reported the version in `package.json` when it started rather than the one it was built from, so a checkout that moved to another commit after building reported the wrong `serverVersion`. `pnpm build` now records the version next to the build.

## [0.9.0] - 2026-12-11

Agents can read the comment threads designers and PMs left in the file with `list_comments`, once you turn it on. Every tool that switches Figma's right sidebar or its tool now puts both back. The bridge protocol is now 0.5.0, so update the extension and the MCP server together, and restart agent sessions started before the update.

`list_comments` and putting the tab and tool back were checked on real Figma with view access, Figma's English UI, and a file whose comments have a single author. Not verified: edit access, guest sessions, Stop or Esc during a read, and the "Author N" numbering with several authors.

### Added

- `list_comments` lists the comment threads of the page Figma shows, or with `scope: "file"` of the whole file, as Figma's Comments panel shows them: each thread's number, page, author, the time as Figma shows it, the full text, the number of replies, and whether it is unread, as compact text with the threads also as fields. It is off until you add `"comments": true` to `~/.figloo/config.json`, since comments are other people's words and names, and until then it fails with `COMMENTS_DISABLED` saying so. It reads at most `limit` threads (default 50, at most 200). By default only the author field is anonymized, as "Author 1", "Author 2", unless the call asks for names with `authors: true`; the comment text goes to your agent, and so to its model provider, as it is, including any @mention or name someone typed, and so do the page names. It does not read replies, resolved threads, or which frame a comment is on, and says so on its last line. Its unread count is of threads, so it can be lower than the count on Figma's Comment tool, which also counts unread replies. To read, it opens the Comments tab, which puts Figma in Comment mode, and then switches back to your tab and tool; it never opens a thread, replies, or resolves, and it saves nothing. It needs a signed-in session and Figma's English UI.

### Changed

- `inspect_nodes`, `get_visual_neighbors`, `capture`, `snapshot_layer`, `survey_frames`, `survey_thumbnails`, `export_asset`, and `export_assets` put back the right sidebar's tab and the tool you had once they are done, also after Stop. Until now they left the sidebar on Properties, and a call started in Comment mode left you on Move, since the Esc they press leaves Comment mode. They now leave Comment mode before they select layers or move the view, and go back to it and to the Comments tab at the end.
- `capture` and `snapshot_layer` say why with `viewNote` when they could not put your view back: what Figma's screen reader mirror, the zoom label, the tool, and the selection count showed, with no names.
- The overlay Figloo shows while it works says that it is Figloo automation reading the page for your coding agent, because you asked your agent to.
- The README describes Figloo as a helper for engineers who turn the Figma design they have open into code, reading that tab on their request with their own access, instead of comparing it with Figma's seats and limits, and a new "Terms and account risk" section explains that automating Figma's web UI may conflict with Figma's terms, which SECURITY.md links to.
- The bridge protocol is 0.5.0, for `list_comments`. A 0.8 extension and a 0.9 server, or the other way around, refuse each other with `PROTOCOL_MISMATCH`, and `get_status` says which side to update.

### Fixed

- A tool call started in Comment mode left you in Move mode, on the Properties tab, and with the view moved. Figma's toolbar holds hidden copies of its tool buttons ahead of the ones on screen, so Figloo's click on Move landed on a copy and did nothing, and without the screen reader mirror, which Figma removes in Comment mode, the view could not be read. Figloo now clicks the buttons on screen, waits for the mirror after leaving Comment mode, and puts Comment mode and the Comments tab back at the end.

## [0.8.2] - 2026-12-10

Screenshots leave out comment pins again. The bridge protocol is still 0.4.0, so a 0.8.1 server works with the 0.8.2 extension and the other way around.

### Fixed

- Screenshots from `capture`, `snapshot_layer`, and `survey_thumbnails` showed comment pins: Figma now draws them inside the shadow root of a `<clustered-pins>` element, which the rule Figloo added in 0.8.0 does not reach. Figloo hides that element while it takes the screenshot, and the pins show again afterwards.

## [0.8.1] - 2026-11-25

Figma is locked while any Figloo tool works in it, so a stray click, scroll, or key no longer breaks a call; Stop or Esc on the overlay cancels it and puts back what Figloo changed. The bridge protocol is still 0.4.0, so a 0.8.0 server works with the 0.8.1 extension and the other way around.

### Changed

- Figma is locked whenever Figloo works in it, not only while `snapshot_layer` and `survey_frames` read: every tool that clicks, scrolls, or presses keys in Figma, and the steps of `capture`, `export_asset`, `snapshot_layer`, and `survey_thumbnails` from first to last. The page is locked behind a clear layer at once, and the card with Stop shows after half a second, so short calls do not flash it; for each screenshot it turns invisible and still keeps input from Figma. Stop or Esc ends the rest of the call and puts back what Figloo changed, and `survey_thumbnails` then still puts the view back.

### Fixed

- Keys pressed while `snapshot_layer` or `survey_frames` read a page reached Figma: on their way to the overlay's Stop button they passed Figma's own listeners, so an Esc cleared the selection, and with Figma holding the focus they were not kept from it at all. Keys are now stopped at the window, wherever the focus is.

## [0.8.0] - 2026-11-24

Agents can survey many frames before snapshotting any: `survey_frames` gives an overview of a page or of the sections the user picks, and `survey_thumbnails` shows the frames on numbered contact sheets. Screenshots no longer show other people's cursors or Figma's toolbar. The bridge protocol is 0.4.0, so update the extension and the MCP server together, and restart agent sessions started before the update.

### Added

- `survey_frames` gives an overview of many frames at once, before choosing which to snapshot: each frame's name, size, layer count, the instances it uses most, the start of its text, and how long its snapshot would take; frames grouped by name; sections; the notes designers wrote on the canvas, in full; components shared across frames, with names that may mean one component; and what is worth a look, such as groups named like an instance elsewhere, pasted screenshots, and frames whose layers are mostly auto-named. It walks the layers panel and selects each frame once for its size, without reading inspection panels: a page of 70 frames holding 7,600 layers took about 30 s. The survey covers the page, or the frames and sections asked for, never switches Figma pages, goes on over several calls, and is saved like a snapshot.
- `survey_thumbnails` lays the frames of a survey out on contact sheets, 12 to an image, each under its number in the survey's overview, to recognize screens whose names say little. It captures each frame as `capture` does, about 1.4 s a frame, puts the user's view back once at the end, and goes on over several calls.

### Changed

- The figloo-implement skill surveys first when work spans many frames, such as a new app, a new feature, or a redesign: it reports the flows, the components the frames share, and the designers' notes, and proposes which frames to snapshot before reading any in full.
- The bridge protocol is 0.4.0, for `survey_frames` and `survey_thumbnails`: update the extension and the MCP server together. A mismatched pair reports `PROTOCOL_MISMATCH` and says which side to update.

### Fixed

- Screenshots from `capture` and `snapshot_layer` showed other people's cursors with their names, and Figma's toolbar with the view-only banner, which could cover the bottom of a tall frame. Figloo hides them, and comment pins, while it takes the screenshot, as it already did with Figma's messages. Other people's selection boxes are drawn in the canvas itself and still show.
- A screenshot of a whole page kept the empty canvas around the page, which zooming to fit leaves on two sides, and was scaled down to fit it. It is now cropped to what is on the page.

## [0.7.0] - 2026-10-12

Snapshots are about twice as fast, values bound to Figma variables are read with the variable's name, and the screenshots of some frames are no longer cropped to one side. Update the extension and the MCP server together for all of it; the bridge protocol is still 0.3.0, so an older half keeps working without the timings and the variable names.

### Added

- Values bound to Figma variables carry the variable's name: `inspect_nodes`, snapshots, and `summarize_snapshot` give it as `variable`, next to the value it stands for, and `map_tokens` lists the project token named like the variable first, as exact when it holds the same value and near when it holds another.
- `pnpm bench:snapshot` shows where a snapshot's time goes: the extension times each phase, such as the screenshot, the walk, and selecting and reading each layer, and the MCP server writes the numbers to its log, never layer names. The timings are an optional field of the bridge protocol, which stays 0.3.0.

### Changed

- Snapshots and screenshots no longer wait about two seconds for Figma's "Zoom to selection" message to go away: Figloo hides Figma's messages while it takes the screenshot and shows them again right after.
- A snapshot opens each collapsed layer it meets together with everything inside it, with one Alt-click, and closes it the same way at the end, instead of one click per layer each way. The layers panel shows what it showed before; a layer that was expanded inside a collapsed one comes back collapsed.
- Reading a layer whose properties match the previous layer's, such as a duplicate, no longer waits 400 ms when the inspection panel's header shows another name, and a snapshot of the layer the user has selected reads it at once.

### Fixed

- A color bound to a Figma variable was unreadable, and a number bound to one, such as a gap, read as the variable's name instead of its value.
- A snapshot of some frames failed with `UI_NOT_READY` ("the screenshot does not show the whole root"), and `capture` cropped them to one side: after zooming, Figma's screen reader mirror kept such a frame up to 141 px away from where it was drawn. Figloo now selects the layer anew after zooming, and a snapshot crops by where the screenshot shows the root.
- The signed-in canary ran the extension's background script from an earlier build, because its browser profile kept the old service worker; it now clears it before each run.

## [0.6.0] - 2026-10-07

`map_tokens` maps a design onto the project's own tokens and components. Only the MCP server changed: the extension's code is the same as in 0.5.0, and the bridge protocol is still 0.3.0.

### Added

- `map_tokens` puts a saved snapshot's colors, text styles, spacing, and corner radii next to the tokens the project already defines, without the Figma tab: exact matches, near ones with what differs (such as a color difference, an alpha, a pixel, or a weight), and values with none, and it lists project components whose names share an instance's words. It reads CSS custom properties, SCSS and Less variables, design token JSON, theme objects in JavaScript and TypeScript such as a Tailwind config, iOS asset catalogs and Swift, Android resources and Compose, and Flutter, from the project directory or a folder in it, skipping dependencies, build output, hidden folders, tests, and `.env` files.
- The figloo-implement skill maps a design onto the project with `map_tokens`: it uses exact matches, shows near and unmatched values to the user before choosing, and reports the mapping as a table.
- Workflow evals for the skill, in an unpublished harness under `tests/skill-eval/` that answers Figloo's tools from mocks, since `claude plugin eval` cannot stand in for a server declared through an MCP bundle.

## [0.5.0] - 2026-10-07

Figloo now says what a tab cannot do and what to do about it: `get_status` lists each tab's limitations, tool errors say whether a retry can help, and `figloo-mcp doctor` checks the setup before an agent session is involved. Update the extension and the MCP server together for all of it; the bridge protocol is still 0.3.0, so an older half keeps working without the new reports.

### Fixed

- A signed-in page without the right sidebar was reported as a guest session, which has none; now Figloo says it cannot find the sidebar and that Figma may have changed its UI.

### Added

- `get_status` lists each tab's `limitations`: what Figloo cannot do there, such as in a guest session, with edit access, with a minimized UI, with Figma's screen reader mirror off, or with a non-English UI, the tools that fail or do less, and what the user can do. When the one open file is `READY` but limited, the `hint` says so too; before, a missing screen reader mirror went unmentioned.
- Tool errors carry a `category` and `retry` advice: `yes` when the same call can work as it is, `after_user` once the user did what the hint asks, and `no` when the agent should do something else first. `docs/mcp-tools.md` lists both for every error code.
- `figloo-mcp doctor` checks, without starting a server or taking the port from anyone, Node.js, the config file and its pairing token, and who holds the port: nobody, a Figloo session with its version and whether an extension is connected to it, an older Figloo that cannot hand over, or another program. Each problem comes with its fix, and the command exits with 1 while any is left. `docs/agent-install.md` has agents run it after installing.
- When the server turns the extension away, `get_status` names both versions and which side to update, or asks to pair again when the token does not match. The extension's options page keeps the server's explanation instead of a bare close code.
- The extension checks the parts of Figma's page it depends on from one list, each marked by how stable its selector is, and reports the ones it did not find in `get_status` and the popup's Diagnostics. A signed-in tab without the right sidebar or the properties panel gets a `UI_CHANGED` limitation.
- A signed-in canary, `pnpm test:canary`, checks on real Figma what a guest cannot reach: the selection, the inspection panel, snapshots, exports, and putting the view back. It runs on the maintainer's machine with a browser profile signed in to a dedicated test account that only views the test file, and `tests/canary/login.mjs` opens that profile for signing in by hand.

## [0.4.3] - 2026-10-07

Update the extension and the MCP server together: the extension finds what it cannot read, and the server reports it. The bridge protocol is still 0.3.0 and the new fields are optional, so an older half keeps working without the new reports.

### Added

- `get_status` reports `access: "edit"` for a file opened with edit access, which Figloo tells by the Design and Prototype tabs Figma shows in the right sidebar in place of Properties. Such a tab is `DEGRADED`, and its detail says that properties, snapshots, and exports do not work there while layers and screenshots do.
- A section of the inspection panel that shows values Figloo cannot read, as after Figma changes its markup, comes with `unreadable: true` in `inspect_nodes`, `snapshot_layer`, and `query_snapshot`. Snapshot outlines mark such layers `[unreadable: …]`, and `snapshot_layer` and `summarize_snapshot` count them in `unreadableLayers`.

### Fixed

- With edit access, `inspect_nodes`, `snapshot_layer`, `export_asset`, and `export_assets` waited for an inspection panel Figma does not show there: a snapshot took about 1.5 seconds per layer and saved every layer without properties or export settings. They now fail at once with `UI_NOT_READY` and say why.
- When the export section shows settings Figloo cannot read, as after Figma's change between 0.4.0 and 0.4.1, `export_asset` stops before it changes anything, instead of adding a setting it could not take out again, and `snapshot_layer` saves the layer's export settings as unreadable instead of as none. A snapshot whose root shows no section Figloo can read fails instead of saving layers without properties.

## [0.4.2] - 2026-10-07

The fix is in the extension, so load the new one after updating. The bridge protocol is still 0.3.0, so the extension also works with the 0.4.1 MCP server.

### Added

- A GitHub Actions workflow runs the integration tests every day against a public Figma file as a guest, to notice changes in Figma's web UI before users run into them.
- `SECURITY.md` describes the local bridge, the extension's permissions, the data Figloo keeps and where design content goes, and how to report a vulnerability. `ROADMAP.md` lists what comes next.

### Changed

- The README starts with what Figloo is for and how it works. Installation and troubleshooting moved to `docs/installation.md` and `docs/troubleshooting.md`, each also in Traditional Chinese.

### Fixed

- For a frame with layers that stay put while it scrolls, Figma's layers panel lists its children under "Fixed" and "Scrolls" header rows. Figloo stopped at the first header: `get_neighbors` returned no children, siblings, or ancestors for the layers of such a frame, only `hasMore: true` and a cursor, and `snapshot_layer` could not read it. Header rows are now passed over, and since they are shorter than layer rows, the rows of the panel are counted and scrolled to from where Figma draws them. The daily canary found this, and the integration tests now fail when a read stops early instead of passing with fewer layers.

## [0.4.1] - 2026-10-06

### Fixed

- `export_asset` and `export_assets` failed every time with `UI_NOT_READY: Figma did not add an export setting` after Figma replaced the file type control of export settings with a new select. Each failed call left a PNG setting behind in the tab, and a layer's own settings were ignored, so a call without `format` exported SVG. `snapshot_layer` reported no export settings for any layer, so retake snapshots made since then. Figloo now reads both the new select and the old control, names Figma's JPEG `JPG` as the tools do, and says so when Figma added a setting that Figloo cannot read instead of reporting that Figma added none.
- `export_asset` with `format` and `scale` returned two files when the layer's own settings use that format at another scale, such as the designer's PNG 1x next to a requested PNG 3x, and a `saveTo` file name then failed with `EEXIST` because it was taken for a folder. For PNG and JPG only the file at the requested scale comes back now, told apart by its size since Figma names the extra file inconsistently, such as `-1` or `@3x`. When several files still come back, a `saveTo` with a file extension is refused before anything is written and the message lists the files; a folder ending with `/` saves them all. `export_assets` keeps the requested scale the same way. Keeping one scale needs the extension and the MCP server of this release together; the `saveTo` check needs only the server.

## [0.4.0] - 2026-10-03

### Added

- `capture` and `snapshot_layer` put the user's zoom and place on the canvas back once they are done, as they already did with the selection, and say so in `viewRestored`. This needs "Adapt content for screen readers" in Figma, whose screen reader mirror tells exactly where the view is. The view stays where it is when the user uses Figma meanwhile.
- `snapshot_layer` compares a new snapshot with the previous one of the same root: it counts the layers new, changed, and removed, names the removed ones, and marks the others in the outline with what changed, such as `[changed: layout, content]`. `query_snapshot` with `changed: true` lists them. An expired snapshot is kept 30 days for this comparison.
- "Diagnostics" in the popup shows a short report for bug reports and copies it: the extension, protocol, and server versions, the browser, the connection, the tab's readiness and the parts of Figma's UI Figloo found, and the codes of the latest errors. It holds no file, page, or layer names and no links. A bug report form on GitHub asks for it.
- `export_assets` exports several layers one after another into one folder of the project: the given refs, or every layer a snapshot marks with export settings. Files keep Figma's names, with the layer's ref added when a name repeats; a call does up to 50 layers in about 150 seconds and hands back the rest.
- `summarize_snapshot` lists the design values of a saved snapshot, or of one section of it, without the Figma tab: every color with what it colors, text style, gap, padding side, corner radius, border width, and shadow, each with how many layers use it, and the instances by name with each combination of their component properties. The figloo-implement skill calls it before mapping a design onto the project's tokens and components.

### Changed

- `snapshot_layer` reads layers of up to 2,000 layers, up from 400. A call still reads for at most three minutes; when layers are left, it returns `complete: false` with its progress, and calling it again with the same root reads on where it stopped. Until the snapshot is whole, `query_snapshot`, `summarize_snapshot`, and `export_assets` answer `SNAPSHOT_INCOMPLETE`.
- A saved snapshot works after the Figma tab reloads: pass its root to `snapshot_layer` with a new context, and every ref of the snapshot works in that context again. Figloo now tells the tab the way down to these layers, so `inspect_nodes`, `capture`, `export_asset`, and the other tools find them even though the page has not shown them since it loaded.
- `export_asset` and `export_assets` report `LAYER_HIDDEN` at once for a hidden layer, or one inside a hidden layer, which Figma does not export, instead of `EXPORT_BLOCKED` after 12 seconds. An `EXPORT_BLOCKED` message now says what Figma did in the page, such as making no file.
- The extension and the MCP server speak bridge protocol 0.3.0, so both must be replaced together; a mismatched pair reports `PROTOCOL_MISMATCH` in `get_status`.
- GitHub Actions builds and publishes each release from its version tag, and computes the checksum table in the release notes from the files it uploads. Every push and pull request runs the build, type checks, and unit tests.

### Fixed

- Snapshots marked instances inside hidden layers, and hidden instances, as visible: Figma dims such rows in purple instead of greying them. They count as hidden now, and so does every layer inside a hidden layer.

## [0.3.2] - 2026-10-02

### Added

- Figloo is released under the MIT License.
- A Quickstart in the README: one sentence to paste into Claude Code or Codex, which installs Figloo by following `docs/agent-install.md` and walks the user through the steps only they can do.

### Changed

- A new icon: an igloo built from rows like a layers panel, white on an indigo tile, in place of the gradient igloo. Tabs Figloo cannot use still show it in gray.

### Fixed

- A read that ran out of time or UI operations could leave the last layer it read selected and the layers panel scrolled away, when the layer the user had selected was out of view in the panel. Figloo now selects the user's layers again and scrolls the panel back.

## [0.3.1] - 2026-10-02

The first published release since 0.1.0. It includes the changes made as 0.2.0 and 0.3.0, which were not released on their own.

### Added

- Several agent sessions can use Figloo, one at a time. One session's server serves the extension and the others stand by. A standby session takes the extension over when one of its tools needs Figma and the serving session has been idle for 10 seconds, and takes over on its own within a few seconds when the serving session exits.
- Sessions are named after the agent, the project folder, and the start time, for example `Claude Code · shop (started 09:15)`. `get_status`, the toolbar tooltip, the popup, and the options page show which one Figloo serves; the options page also shows the last handover.
- `get_status` reports the bridge's `role` and `holder`, and while standing by lists the serving session's tabs. With several design tabs open, its hint asks the agent to use the `tabId` from the pasted prompt or to ask the user.
- While `snapshot_layer` reads, Figma shows an overlay with the progress and a Stop button. Stop or Esc ends the read and puts the layers panel and the selection back.
- `snapshot_layer` pauses while the Figma tab is in the background and continues once it is back, within its three minutes. A read that runs out of time in the background puts the layers panel back when the tab returns.
- The figloo-implement skill guides an agent through implementing a Figma page or component, looking at a design, and exporting assets.
- A Claude Code plugin and marketplace install the MCP server and the skill together. The server also ships as an MCP bundle, `figloo-mcp-<version>.mcpb`.
- `list_pages` results include `complete`, which is false when the pages list kept changing or showed signs of pages it had not drawn.

### Changed

- A tool that needs Figma while another session is using Figloo returns `BUSY` with that session's name.
- `list_pages` waits until Figma's pages list stops changing, up to two seconds, so each call takes about 200 ms longer.
- Servers from 0.1.0 cannot hand the extension over. Restart every agent session that still runs one. The bridge protocol stays 0.2.0.

### Fixed

- `list_pages` could return only some of a file's pages on its first call.

## [0.1.0] - 2026-10-02

### Added

- `snapshot_layer` reads a layer and everything inside it, up to 400 layers, in one call: a screenshot, and each layer's place, size, visibility, export settings, and inspection panel. Snapshots are saved under `~/.figloo/snapshots/` for 24 hours, set by `snapshotTtlHours` in the config file. `image.alignment` says whether the root's place in the screenshot was checked against the screenshot itself.
- `query_snapshot` looks layers up in a saved snapshot without the Figma tab: by ref, or by text, type, and the layer they are inside.
- `get_visual_neighbors` lists a layer's siblings by where they are on screen, with the side, gap, and offset in design pixels.
- When the selected layer is a screen frame, the popup's prompt asks the agent to implement that page and to take a snapshot of it first.
- The README is also available in Traditional Chinese (Taiwan).

### Changed

- `get_anchor` returns up to 20 selected layers instead of refusing a multiple selection.
- The extension and the MCP server speak bridge protocol 0.2.0, so both files must be replaced together; a mismatched pair reports `PROTOCOL_MISMATCH` in `get_status`.

### Fixed

- `capture` no longer crops around a layer's old place when the zoom barely changes, for example from 100% to 93%.
- `get_visual_neighbors` measures lines, which have no height on screen.

## [0.0.1] - 2026-10-01

### Added

- The first release: a Chrome extension and a local MCP server that let a coding agent read a Figma design file through the Figma web UI, for engineers with view access. Figloo never edits the design.
- `get_status`, `list_pages`, `explore_page`, `get_anchor`, and `get_neighbors` list pages and walk the layer tree in bounded steps.
- `inspect_nodes` returns what Figma's inspection panel shows for up to 5 layers.
- `capture` takes a screenshot of a layer or a whole page.
- `export_asset` exports icons and images as SVG, PNG, JPG, or PDF and hands them straight to the agent.
- The toolbar icon and popup show the tab's status, the selected layer's path and children, and a prompt to copy for the agent.
- `figloo-mcp pair` prints the pairing token and port to paste into the extension's options page.

[Unreleased]: https://github.com/g761007/figloo/compare/v0.9.1...HEAD
[0.4.1]: https://github.com/g761007/figloo/releases/tag/v0.4.1
[0.4.0]: https://github.com/g761007/figloo/releases/tag/v0.4.0
[0.3.2]: https://github.com/g761007/figloo/releases/tag/v0.3.2
[0.3.1]: https://github.com/g761007/figloo/releases/tag/v0.3.1
[0.1.0]: https://github.com/g761007/figloo/releases/tag/v0.1.0
[0.0.1]: https://github.com/g761007/figloo/releases/tag/v0.0.1
