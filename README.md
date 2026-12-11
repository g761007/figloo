<p align="center">
  <img src="apps/extension/static/icons/color-128.png" width="96" height="96" alt="Figloo">
</p>

<h1 align="center">Figloo</h1>

<p align="center">
  <strong>A helper for engineers: turn the Figma design you have open into faithful code.</strong><br>
  A Chrome extension and a local MCP server for Claude Code and Codex. When you ask, your coding agent reads the Figma tab you already have open, with your own view access, and builds from the design's exact values instead of guessing from a screenshot.
</p>

<p align="center">
  <a href="https://github.com/g761007/figloo/actions/workflows/ci.yml"><img src="https://github.com/g761007/figloo/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/g761007/figloo/actions/workflows/figma-canary.yml"><img src="https://github.com/g761007/figloo/actions/workflows/figma-canary.yml/badge.svg" alt="Daily Figma canary"></a>
  <a href="https://github.com/g761007/figloo/releases/latest"><img src="https://img.shields.io/github/v/release/g761007/figloo" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/g761007/figloo" alt="MIT License"></a>
</p>

<p align="center">English | <a href="README.zh-TW.md">繁體中文</a></p>

Figloo is built to help engineers who turn Figma designs into code. Select a screen in Figma, paste one line into your coding agent, and it builds the page from the real design: the exact spacing, colors, and text styles, your project's own tokens and components, and the icons exported into your repository. You spend less time measuring values by eye and going back and forth over details. Figloo is a local helper: when you ask your agent, it reads what Figma's web UI shows in the browser tab you have open, with the view access you already have to the file. It may move the view and the selection while it reads, and puts them back, but it never edits the design. Before you use it, read [Terms and account risk](#terms-and-account-risk).

## Why Figloo

- **Works from the design you are looking at.** Figloo reads the design in your own signed-in browser tab, on your request, and only what your access to the file already shows you.
- **Exact values, so you are not measuring a screenshot.** Sizes and sizing modes, auto layout, padding, gaps, corner radii, colors, borders, shadows, text styles, component properties, and the Figma variables behind them, exactly as Figma's inspection panel shows them.
- **Code in your project's own terms.** `map_tokens` puts every color, text style, spacing value, and radius of a design next to the tokens and components your project already has, for web, iOS, Android, and Flutter projects, and the agent asks you about the near and missing ones.
- **Built for whole screens.** A snapshot reads a screen of up to 2,000 layers, about 40 seconds for 600, and saves it, so the agent looks values up, summarizes them, and compares versions without touching Figma again.
- **It starts from what you point at.** The agent begins at the layers you selected, and every call reads a bounded part of the file instead of scanning all of it.
- **Local.** There is no Figloo server or account, and the bridge listens only on `127.0.0.1`. See [Privacy and security](#privacy-and-security).

Figma's own [MCP server](https://developers.figma.com/docs/figma-mcp-server/) and [REST API](https://developers.figma.com/docs/rest-api/) are Figma's supported ways for tools to read files; what they offer depends on your Figma plan and seat. Figloo is an unofficial helper for engineers who want their coding agent to work from the design they have open in the browser.

## How it works

```mermaid
flowchart LR
  agent["Coding agent<br/>Claude Code, Codex"] -- "MCP over stdio" --> server["Figloo MCP server<br/>on your machine"]
  server -- "WebSocket on 127.0.0.1" --> extension["Figloo extension"]
  extension -- "reads the page" --> tab["Figma tab<br/>in your browser"]
```

The agent calls Figloo's tools over MCP. The server, which the agent starts, passes each call to the extension, whose content script reads the Figma tab's layers panel and inspection panel, selecting and expanding layers the way you would, and puts your selection and view back afterwards. It uses no Figma REST API, official Figma MCP, Figma plugin, or private internal state.

## Quickstart

Paste this into your coding agent, Claude Code or Codex:

```text
Install Figloo for me by following https://raw.githubusercontent.com/g761007/figloo/main/docs/agent-install.md
```

The agent checks Node.js, downloads the latest release and verifies its checksums, registers the MCP server (as a plugin in Claude Code), and gives you a pairing token. It then walks you through the three steps only you can do:

1. Load the extension: on `chrome://extensions` (or `arc://extensions`), turn on Developer mode, click "Load unpacked", and pick the folder the agent names.
2. Paste the token and port into the extension's options page.
3. In Figma, use the English UI and turn on "Adapt content for screen readers".

Then start a new agent session, open a Figma design file, and ask the agent to call `get_status`. [docs/installation.md](docs/installation.md) describes the same steps by hand.

## What a session looks like

1. In Figma, select the screen you want to build, click the Figloo icon in the toolbar, and click **Copy prompt for the agent**.
2. Paste it into your coding agent and say what you need, for example "Build this screen with our components."
3. Guided by the [figloo-implement skill](#the-figloo-implement-skill), the agent:
   - checks the connection with `get_status`,
   - takes a snapshot of the screen with `snapshot_layer`,
   - maps its values onto your tokens and components with `map_tokens`, and asks you about the near and missing ones,
   - exports the icons and images it needs with `export_assets`,
   - builds the page, compares it with the screenshot, and reports what it used.

For work that spans many screens, such as a new app, a new feature, or a redesign, ask the agent to go through the page or the sections you point at first. It surveys every frame with `survey_frames`, looks at the ones whose layer names say little with `survey_thumbnails`, tells you the flows, the components the screens share, and the notes your designers left on the canvas, and proposes which screens to snapshot before reading any of them in full.

## Requirements

- A coding agent that uses MCP servers: Claude Code is verified; Codex has its own install steps, not yet verified end to end
- Node.js 24 to run the MCP server (see `.node-version`)
- A Chromium browser that loads unpacked extensions: Arc and Google Chrome are verified on macOS; other Chromium browsers are expected to work
- A Figma account with at least view access to the file, using Figma's English UI
- pnpm 10, only to build from source (see `packageManager` in `package.json`)

## Install

The [Quickstart](#quickstart) has your agent install the latest release. To install by hand, from the release files or from source, see [docs/installation.md](docs/installation.md#install).

## Set up

Setting up takes four steps: load the extension, register the MCP server with your agent (in Claude Code, the plugin also installs the [figloo-implement skill](#the-figloo-implement-skill)), pair once, and prepare Figma. [docs/installation.md](docs/installation.md#set-up) walks through them and explains the permissions the extension asks for.

## Tools

| Tool | What it does |
|---|---|
| **Find your way** | |
| `get_status` | Whether the extension is connected, and every open Figma tab with its readiness, access, and limitations, with a `hint` when something needs attention. |
| `list_pages`, `explore_page` | The file's pages, and the layers directly on one. |
| `get_anchor` | The layers you selected, as the starting point. |
| `get_neighbors` | A layer's parent, ancestors, siblings, or children, a page at a time. |
| `get_visual_neighbors` | A layer's siblings by where they sit on screen, with the gaps between them. |
| **Read the design** | |
| `inspect_nodes` | Everything the inspection panel shows for up to 5 layers, including the Figma variables values are bound to. |
| `capture` | A screenshot of a layer or the whole page. |
| `list_comments` | Off until you turn it on. The comment threads on the page or in the file, as Figma's Comments panel shows them: number, time, full text, how many replies, and whether unread, with the author field as "Author 1", "Author 2" unless the agent asks for names; the text is passed as it is, @mentions and names in it included. Replies, resolved threads, and which frame a comment is on are not read. |
| **Survey many frames** | |
| `survey_frames` | An overview of every frame on a page or in the sections you pick, without reading their inspection panels: sizes, layer counts, flows by name, the notes on the canvas, shared components, and what is worth a look. About 30 seconds for 70 frames. |
| `survey_thumbnails` | The frames of a survey on numbered contact sheets, 12 to an image. |
| **Work from snapshots** | |
| `snapshot_layer` | Reads a screen of up to 2,000 layers with a screenshot, saves it, and says what changed since the last snapshot of it. |
| `query_snapshot` | Looks layers up in a snapshot by ref, text, type, or section, without the Figma tab. |
| `summarize_snapshot` | The colors, text styles, spacing, radii, shadows, and components a snapshot uses. |
| `map_tokens` | Puts those values next to your project's tokens and components: exact, near with what differs, or missing. |
| **Export** | |
| `export_asset`, `export_assets` | Exports layers as SVG, PNG, JPG, or PDF at the scales you need, into your project. |
| `release_context` | Forgets a context and its layer refs. |

Every parameter, result field, and error code is in [docs/mcp-tools.md](docs/mcp-tools.md).

Good to know:

- Figma applies selection, zoom, and page changes only while its tab is visible, so keep the Figma tab beside your agent window. Reading pages and the selection works from a background tab; the tools that need the tab on screen say so with `TAB_IN_BACKGROUND`, and a snapshot pauses until the tab is back.
- The tools select layers one after another, and `capture`, `snapshot_layer`, and `survey_thumbnails` zoom the view. Your selection is put back afterwards, and so are the zoom and the place on the canvas when "Adapt content for screen readers" is on.
- The tools that read the inspection panel switch the right sidebar to Properties, and `list_comments` switches it to Comments, which puts Figma in Comment mode; both switch back to your tab and tool when they are done. `list_comments` and this switching back have been verified only with view access.
- With several Figma tabs open, the prompt from the popup names its tab; without it, `get_status` asks the agent to check with you which file to use.

## Toolbar icon and popup

The icon shows, for the tab you are looking at, whether Figloo can use it. Hover over it for the reason and for which coding agent session Figloo serves.

| Icon | Meaning |
|---|---|
| Indigo | A Figma design file Figloo can read. |
| Indigo with an amber `!` | A design file Figloo can read with a limitation, such as a guest session or a minimized UI. |
| Gray | Not a Figma design file, or the file is still loading. |
| Gray with a red `!` | A Figma design page Figloo cannot read. |

The popup shows the file, the page, whether Figloo is ready, and the selected layer's path and children.

- **Copy prompt for the agent** copies text to paste into your coding agent: it names the file, the tab, and the selected layer, and tells the agent which tools to start with. For a selected screen, it asks for a snapshot first. The popup shows the prompt before you copy it.
- **Diagnostics** shows a short report for a [bug report](https://github.com/g761007/figloo/issues/new?template=bug_report.yml): versions, browser, connection, readiness, and the latest error codes, with no file, page, or layer names and no links.

## The figloo-implement skill

[`plugins/figloo/skills/figloo-implement/`](plugins/figloo/skills/figloo-implement/SKILL.md) guides an agent through implementing a Figma page or component with Figloo: check the connection, settle what to build, take a snapshot, map the design onto the project's tokens and components, read the details section by section, build, compare the result with the screenshot, and report. It also covers looking at a design and exporting assets. The agent picks it up when you paste a prompt from the popup or ask to build or export from the design you have open.

The Claude Code plugin includes it. To use it without the plugin, copy or link the folder:

| Agent | Where the folder goes | How to call it by name |
|---|---|---|
| Claude Code | `~/.claude/skills/figloo-implement` | `/figloo-implement` |
| Codex | `~/.agents/skills/figloo-implement` | `$figloo-implement` |

Codex also needs the MCP server registered in `~/.codex/config.toml`, as shown in [Register the MCP server](docs/installation.md#2-register-the-mcp-server-with-your-agent).

## Troubleshooting

Start with `get_status`: ask the agent to call it, and its `hint` says what to fix, while each tab lists the limitations it has and what to do about them. Outside an agent session, `figloo-mcp doctor` checks Node.js, the config file, and who holds the port. [docs/troubleshooting.md](docs/troubleshooting.md) lists where else to look and the common problems, from `DISCONNECTED` to `BUSY`.

## Terms and account risk

Figloo automates Figma's web UI in your browser on your behalf. Read this before you use it. It is not legal advice.

- Figma's [Acceptable Use Policy](https://www.figma.com/legal/aup/) (effective 2026-12-07) does not allow accessing Figma or Figma content programmatically without Figma's written permission. Figloo does not have that permission, and it works by automating Figma's web UI, so using it may conflict with Figma's terms.
- Under Figma's [Terms of Service](https://www.figma.com/legal/tos/) (section 2.4(b), effective 2026-12-07), what an AI agent does on your behalf counts as your own action. Any risk to your Figma account is yours.
- Organization and Enterprise accounts are also governed by your company's agreement with Figma. Check with your Figma admin before you use Figloo with them.
- What Figloo reads goes to your coding agent and its model provider: layer names, text, values, and screenshots, and, from 0.9, comments other people wrote, once you turn `list_comments` on. Check that provider's data retention and model training settings.

## Privacy and security

Figloo runs on your machine. The MCP server listens only on `127.0.0.1` and accepts only the Figloo extension, identified by its pinned ID and the pairing token. Figloo has no server or account of its own, and it hands design content only to the agent that called the tool; what the agent does with it, such as sending it to its model provider, is up to the agent. Comments are other people's words with their names, so `list_comments` is off until you add `"comments": true` to `~/.figloo/config.json`; once on, it replaces only the author field with "Author 1", "Author 2" unless the agent asks for names with `authors: true`. The comment text goes to the agent, and so to its model provider, as it is, including any @mention or name someone typed, and so do the page names. Figloo saves none of it. Snapshots stay in `~/.figloo/snapshots/` and surveys in `~/.figloo/surveys/`. [SECURITY.md](SECURITY.md) has the details and how to report a vulnerability.

## Status and roadmap

Figloo is developed and tested against real Figma pages: every release passes its test suite and an end-to-end test in a real browser, and a canary runs against Figma every day to catch changes in its web UI early. Its version is still 0.x, so tools and results may change between minor versions.

- [CHANGELOG.md](CHANGELOG.md): what each release changed.
- [ROADMAP.md](ROADMAP.md): what comes next, from other Figma UI languages to more browsers and distribution.
- [docs/compatibility/](docs/compatibility/README.md): supported browsers and Figma settings, known limitations, and what was verified on real Figma pages.

## Contributing

Bug reports and pull requests are welcome.

- **Found a bug?** Open a [bug report](https://github.com/g761007/figloo/issues/new?template=bug_report.yml) and paste the Diagnostics from the popup.
- **Want to change the code?** [docs/development.md](docs/development.md) covers building, the test suites, and how releases are made. Figma's web UI changes without notice, so changes to how Figloo reads it come with a captured fixture and a test.
- **Found a security issue?** Report it privately as described in [SECURITY.md](SECURITY.md).

## License

Figloo is released under the [MIT License](LICENSE).
