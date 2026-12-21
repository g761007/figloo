# Roadmap

Where Figloo is going, by area and by release. Figloo is versioned 0.x: a minor version adds features, a patch fixes problems, and tools and results may still change between minor versions. [CHANGELOG.md](CHANGELOG.md) lists what each release changed. The detailed plan behind this roadmap, in Traditional Chinese, is [docs/plans/2026-10-06-productization-and-reliability.md](docs/plans/2026-10-06-productization-and-reliability.md).

Current release: 0.9.1.

## Principles

1. **User intent first.** The user's selection is the main context.
2. **Snapshot first for large work.** Implementing a whole screen starts with a snapshot.
3. **Bounded live exploration.** No unbounded scans of a Figma file.
4. **Local by default.** Figloo needs no cloud service of its own.
5. **Read-only by design.** Figloo never edits the design.
6. **Compatibility is a product feature.** Keeping up with Figma's web UI is core quality, not an implementation detail.
7. **Skills define the workflow.** The MCP tools provide capabilities; the figloo-implement skill decides how to use them.
8. **Reuse project conventions.** Agents use the project's tokens, components, and asset conventions before Figma's raw values.
9. **Fail loudly.** When Figloo cannot read part of Figma's UI, it says so instead of returning an empty value that looks normal.

A new tool is added only for a new kind of operation. Another filter over data Figloo already reads goes into `query_snapshot` or an existing parameter.

## Done after 0.4.1: documentation and the Figma canary

These changed no released files, so they shipped without a release.

- A product-first README, with installation and troubleshooting in their own documents, in English and Traditional Chinese.
- This roadmap and [SECURITY.md](SECURITY.md).
- A daily canary on GitHub Actions that runs the integration tests against a public Figma file as a guest, to notice changes in Figma's web UI before users do.

## 0.4.2 (released): what the canary found first

On its first green run, the canary showed that Figloo stopped at the "Fixed" and "Scrolls" header rows Figma puts among the children of a frame with layers that stay put while it scrolls, and that the integration tests passed anyway with no layers read. 0.4.2 fixes the reading and makes the tests fail on reads that stop early.

## 0.4.3 (released): fail loudly

When Figloo cannot read part of Figma's UI, it now says so instead of returning an empty value that looks normal. A file opened with edit access, where Figma shows the Design panel instead of the inspection panel, is reported by `get_status` and refused at once by the tools that read properties and exports. Export settings and inspection panel sections Figloo cannot read are marked as unreadable, and snapshots count the layers that have them.

## After 0.4.3: a signed-in canary, then refactoring

- **A signed-in canary**, run locally with a dedicated test account, for what only appears once a layer is selected, such as the inspection panel and the export section. A guest cannot select layers, so the daily canary does not reach them. Done as `pnpm test:canary`, run by hand when it matters, such as before a release.
- **Internal refactoring** with no change in behavior, once that canary can check it: `apps/extension/src/adapter/ops.ts` and `apps/extension/src/background.ts` are split into modules by concern. `packages/protocol/src/index.ts` stays one file for now, since its schemas refer to each other.

Refactoring alone makes no release. A fix for a problem a canary finds ships at once, as the next patch, as 0.4.2 did.

## 0.5.0 (released): reliability and developer experience

- `get_status` reports, for each tab, which capabilities Figloo found and which tools a missing one affects, such as the screen reader mirror that `get_visual_neighbors` and view restore need.
- One list of the parts of Figma's UI that Figloo depends on, each marked by how stable it is, shared by the readiness probe, the canary, and Diagnostics.
- Error codes grouped by kind, each saying whether a retry can help, next to the hints they already carry.
- `figloo-mcp doctor` for what can go wrong before the extension connects: Node.js, the config file, the pairing token, and the port. `get_status` checks the rest step by step.
- `PROTOCOL_MISMATCH` names the versions on both sides and which one to update.
- A better agent install, troubleshooting built around these checks, and an updated compatibility table.

Done when a coding agent in a fresh environment follows the README Quickstart, installs Figloo, and completes a first design-to-code task, without the user needing to know how Figloo works. It passed on 2026-10-12 with Claude Code and Chrome on macOS; the agent install now says how to show the hidden `~/.figloo` folder in the file picker.

## 0.6.0 (released): design intelligence

- `map_tokens` puts a snapshot's colors, text styles, spacing, and radii next to the tokens the project already defines, exact or near, across web, iOS, Android, and Flutter projects, and lists project components whose names match the design's instances.
- The figloo-implement skill uses it: exact matches as they are, near and unmatched values shown to the user before choosing, and a mapping table in its report.
- Workflow evals check that the skill calls the tools in order and asks before taking a near token, with Figloo's tools mocked.

Next in this area, once real projects have used it: grouping a design's values by what they are for, and detecting more of a project's conventions.

## 0.7.0 (released): performance

- `pnpm bench:snapshot` times each phase of a snapshot. A 605-layer screen in Arc went from 75 to 40 seconds: snapshots no longer wait for Figma's zoom message, open and close a subtree with one Alt-click each, and stop waiting for layers whose properties match the previous one's. What is left is mostly Figma drawing the selection and the inspection panel, about 60 ms per layer.
- Research into incremental snapshots ended with no: comparing screenshots misses exact colors, covered layers, and settings that are not drawn, such as export settings, and a missed change would leave an agent with stale values. Snapshots stay full reads, cached for 24 hours.
- Values bound to Figma variables are read with the variable's name, and `map_tokens` maps them to the project token named like the variable.

## 0.8.0 (released): surveying many frames

- `survey_frames` gives an agent an overview of many frames before it snapshots any: it walks each frame's layers without reading inspection panels, about 30 seconds for 70 frames, and returns the frames with sizes and layer counts, flows by name, the notes designers left on the canvas, components shared across frames and the names that may mean one, and what is worth a look. The user decides the scope, a page or sections, and Figloo never switches Figma pages for it.
- `survey_thumbnails` shows the frames of a survey on numbered contact sheets, for the screens whose layer names say little.
- The figloo-implement skill surveys first when work spans many frames, such as a new app, a new feature, or a redesign, and proposes which frames to snapshot before reading any in full.
- Screenshots leave out other people's cursors, Figma's toolbar with the view-only banner, and comment pins, and a screenshot of a whole page leaves out the empty canvas around it.
- The bridge protocol is 0.4.0.

## 0.8.1 (released): Figma locked while Figloo works

- Every tool that clicks, scrolls, or presses keys in Figma locks the page until it is done, across all the steps of a capture, an export, a snapshot, or thumbnails, with a card and Stop after half a second; screenshots never show it.
- Keys no longer reach Figma during a read, whichever element has the focus.

## 0.8.2 (released): comment pins out of screenshots

- Screenshots leave out comment pins again, now that Figma draws them in a shadow root.

## 0.9.0 (released): comments, opt-in

- `list_comments` reads the comment threads of the page or the file from Figma's Comments panel. It is off until the user turns it on, the author field is "Author N" unless names are asked for, and the text comes as written.
- Every tool that switches the right sidebar or the tool puts both back when it is done, and leaves Comment mode before it reads the view.
- The overlay says it is Figloo automation working for the user's coding agent, and the README describes Figloo plainly, with a section on Figma's terms and the account risk.
- The bridge protocol is 0.5.0.

## 0.9.1 (released): idle sessions stop blocking new ones

- `get_status` takes Figloo over from an idle session and reports `BUSY` with an estimate while another session works.
- Sessions no longer poll for the port, an older server lets go of it when the extension refuses it, and the extension reconnects within seconds.
- The bridge protocol is still 0.5.0.

## 0.10 and later: compatibility and distribution

- Figma UI languages other than English, starting with the parts that depend on English labels.
- More Chromium browsers, and noticing a new generation of Figma's UI.
- The Chrome Web Store, if its policy allows the permissions Figloo needs. Publishing there changes the extension ID the server trusts, so it needs a migration plan.

## 1.0

Figloo stays 0.x until all of these hold:

- The core workflow is stable: open Figma, select a screen, take a snapshot, implement it, export its assets, and verify the result.
- A signed-in canary covers the UI that appears after selection and has stayed green for weeks, every part of the UI Figloo reads fails loudly when it cannot be read, and the snapshot format is stable.
- Installing is easy, `doctor` and the update path are clear, errors say how to recover, and the Quickstart passes in a fresh environment.
- Security is documented, and the tool contract and the figloo-implement skill are stable and covered by evals.

## Not planned

Unless a clear use case comes up: many more MCP tools, reverse-engineering Figma's object model, scanning whole large files, a cloud backend, accounts, remote snapshot storage, or a team collaboration platform. Editing designs is out of scope.
