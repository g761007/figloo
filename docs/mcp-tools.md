# Figloo MCP tools

Generated from the tools the server registers by `apps/mcp/test/tool-docs.test.ts`; the test fails when this file is out of date. Regenerate it with `pnpm --filter @figloo/mcp docs:tools`.

Every tool returns its result as JSON text and as `structuredContent`. A failed call returns `isError: true` with the text `{"error": {"code", "message", "hint"}}`, where `hint` tells the agent what to do next.

## get_status

Report whether the Figloo browser extension is connected, which Figma design tabs are open, and what each tab can read. Call this first. When another agent session holds Figloo and has been idle for 10 seconds, this takes it over, as any Figma tool would, and waits a few seconds for the extension; while that session is working, the status is BUSY with when to try again. Each tab lists its limitations: what Figloo cannot do there, such as in a guest session or with Figma's screen reader mirror off, the tools that fail or do less, and what the user can do about it.

No parameters.

| Result field | Type |
|---|---|
| `status` | "DISCONNECTED" or "NO_DESIGN_TAB" or "LOADING" or "READY" or "DEGRADED" or "INCOMPATIBLE" or "BUSY" |
| `protocolVersion` | string |
| `bridge` | object with listening, port, error, role, holder, holderIdleInMs |
| `extension` | object with connected, extensionVersion, userAgent, connectedAt, lastDisconnectAt, lastError, rejected |
| `tabs` | array of object with tabId, windowId, url, title, fileKey, fileName, nodeIdFromUrl, readiness, access, uiLocale, capabilities, layerRowCount, visible, probedAt, detail, missingAnchors, limitations |
| `tabsFresh` | boolean |
| `hint` | string or null |

## get_anchor

Start exploring from the layers the user selected in a Figma tab. Returns the selected layers (the anchors) and a contextId for get_neighbors. anchor is the first selected layer; anchors lists every selected layer found, in layers panel order, at most 20. Fewer anchors than selectionCount means the rest are hidden in collapsed groups; ask the user to reveal them if they matter. When the user pasted a Figloo prompt, use its tabId; otherwise take one from get_status.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `tabId` | integer | yes | Figma tab: the tabId in the prompt the user pasted, or one from get_status |

| Result field | Type |
|---|---|
| `contextId` | string |
| `tabId` | integer |
| `fileKey` | string |
| `page` | string or null |
| `selectionCount` | integer, at least 0 |
| `anchor` | object with ref, name, nameTruncated, type, depth, position, siblingCount, parentRef, hasChildren, childCount, insideInstance, link |
| `anchors` | array of object with ref, name, nameTruncated, type, depth, position, siblingCount, parentRef, hasChildren, childCount, insideInstance, link |

## get_neighbors

List layers related to a ref within a context. relation is one of: parent; ancestors (nearest first, up to the layer on the page); siblings (all children of the ref's parent in layer order, including the ref); children (direct children only). Returns at most limit summaries (default 20, max 50); pass nextCursor to continue. Only refs returned in this context are accepted, and nothing beyond the requested relation is read. For children, depth (max 3) also lists deeper levels breadth first within the same limit; such a tree has no cursor, so query deeper layers directly when hasMore is true. Listing children may expand layers in the Figma layers panel; they are collapsed again afterwards, and collapsed layers can only be expanded while the Figma tab is visible.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `contextId` | string | yes |  |
| `ref` | string | yes | A ref returned earlier in this context |
| `relation` | "parent" or "ancestors" or "siblings" or "children" | yes |  |
| `cursor` | string | no | nextCursor from the previous page of the same ref and relation |
| `limit` | integer 1 to 50 | no |  |
| `depth` | integer 1 to 3 | no | children only: levels to include, default 1 |

| Result field | Type |
|---|---|
| `contextId` | string |
| `ref` | string |
| `relation` | "parent" or "ancestors" or "siblings" or "children" |
| `nodes` | array of object with ref, name, nameTruncated, type, depth, position, siblingCount, parentRef, hasChildren, childCount, insideInstance, link |
| `coverage` | object with fromPosition, toPosition, total |
| `hasMore` | boolean |
| `nextCursor` | string or null |
| `stopReason` | "complete" or "limit" or "time_budget" or "scan_budget" or "output_budget" or "ui_timeout" |
| `uiOps` | integer, at least 0 |
| `elapsedMs` | number, at least 0 |

## list_pages

List the pages of the Figma file open in a tab and which one is shown. Works while the tab is in the background. complete is false when Figma's pages list kept changing or showed signs of pages it had not drawn: call list_pages again after a moment, and treat the list as partial if it stays false.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `tabId` | integer | yes | Figma tab: the tabId in the prompt the user pasted, or one from get_status |

| Result field | Type |
|---|---|
| `tabId` | integer |
| `fileKey` | string |
| `pages` | array of object with name, current |
| `complete` | boolean |

## explore_page

Open a page of the Figma file (the shown page when page is omitted) and list the layers directly on it, usually frames and sections. Returns a contextId for get_neighbors, inspect_nodes, and capture, so exploring does not depend on what the user selected. Switching pages needs the Figma tab visible on screen and changes the page the user sees. When hasMore is true, continue with get_neighbors(ref = nodes[0].ref, relation = siblings, cursor = nextCursor).

| Parameter | Type | Required | Description |
|---|---|---|---|
| `tabId` | integer | yes | Figma tab: the tabId in the prompt the user pasted, or one from get_status |
| `page` | string | no | Page name from list_pages |
| `limit` | integer 1 to 50 | no |  |

| Result field | Type |
|---|---|
| `contextId` | string |
| `tabId` | integer |
| `fileKey` | string |
| `page` | string or null |
| `nodes` | array of object with ref, name, nameTruncated, type, depth, position, siblingCount, parentRef, hasChildren, childCount, insideInstance, link |
| `total` | integer, at least 0 or null |
| `hasMore` | boolean |
| `nextCursor` | string or null |

## get_visual_neighbors

List the siblings of a layer by where they are on screen: direction right, left, below, or above, or nearest (default) for all of them by distance. Each one has its side, whether it shares a row or column with the layer (inLine), the edge-to-edge gap, and its offset and size. Lengths are design pixels, measured on screen and divided by the zoom; text layers, which Figma does not place on screen, are placed from the inspection panel instead. Use inspect_nodes for exact values. Only layers in the same parent are compared; call it again on an ancestor to look further out. Needs Figma's Adapt content for screen readers setting and the Figma tab on screen. Siblings are selected in turn, and the user's selection is put back afterwards.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `contextId` | string | yes |  |
| `ref` | string | yes | A ref returned earlier in this context |
| `direction` | "nearest" or "right" or "left" or "below" or "above" | no | Default nearest |
| `limit` | integer 1 to 20 | no | Default 10 |

| Result field | Type |
|---|---|
| `contextId` | string |
| `ref` | string |
| `direction` | "nearest" or "right" or "left" or "below" or "above" |
| `reference` | object with width, height |
| `zoom` | number or null |
| `neighbors` | array of object with ref, name, nameTruncated, type, depth, position, siblingCount, parentRef, hasChildren, childCount, insideInstance, link, side, inLine, gap, offset, size |
| `compared` | integer, at least 0 |
| `unplaced` | array of string |
| `siblingsHasMore` | boolean |
| `userSelectionRestored` | boolean |
| `uiOps` | integer, at least 0 |
| `elapsedMs` | number, at least 0 |

## inspect_nodes

Read what Figma's inspection panel shows for up to 5 layers of a context. layout: size and sizing mode, position in the parent, auto layout flow, padding, gap, corner radius. appearance: fills, borders, shadows, image file names. typography: text content and, per style run, font, weight, style, size, line height, letter spacing. component: component properties and the parent component. Values are exactly as Figma displays them; a value or color bound to a Figma variable gives what it stands for, with the variable's name in variable. Groups a layer does not have are listed in notShown, and a section Figloo saw but could not read comes with unreadable: true and no values. Each layer is selected in turn, so the Figma tab must be visible; the user's selection is put back afterwards.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `contextId` | string | yes |  |
| `refs` | array of string | yes | Refs returned earlier in this context |
| `groups` | array of "layout" or "appearance" or "typography" or "component" | no | Default: all groups |

| Result field | Type |
|---|---|
| `contextId` | string |
| `nodes` | array of object with ref, name, type, sections, notShown |
| `userSelectionRestored` | boolean |
| `uiOps` | integer, at least 0 |
| `elapsedMs` | number, at least 0 |

## capture

Screenshot a layer of a context, zoomed to fit the screen, or the whole page when ref is omitted. Returns a JPEG at most 1568 px on its long edge as visual reference; read exact values with inspect_nodes. The Figma tab must be visible. The view zooms to the target for the screenshot; the user's selection is put back, and so are their zoom and place on the canvas when Figma's screen reader mirror is on (viewRestored).

| Parameter | Type | Required | Description |
|---|---|---|---|
| `contextId` | string | yes |  |
| `ref` | string | no | A ref returned earlier in this context; omit for the whole page |

| Result field | Type |
|---|---|
| `contextId` | string |
| `ref` | string or null |
| `width` | integer |
| `height` | integer |
| `cropSource` | "layer" or "canvas" |
| `zoom` | string or null |
| `userSelectionRestored` | boolean |
| `viewRestored` | boolean |
| `viewNote` | string |

## export_asset

Export a layer of a context with Figma's Export button and hand the files over: SVG markup inline, and PNG or JPG up to 1568 px as an image. Choose format and scale for the project, for example by checking how it already stores icons: SVG for web or Android vector drawables, PDF or PNG at 1x, 2x, and 3x for iOS, PNG at 1x to 4x for Android densities. One call exports one scale. With format, a temporary setting in that format and scale is added and removed again, unless the layer already has that exact setting, and only files in that format are returned, for PNG and JPG only the one at that scale. Without format, the designer's own export settings decide, and a layer without settings exports as SVG. With saveTo, the files are also written inside the project directory. Figma names files after the layer without a scale suffix, so give a full file name such as icons/close@2x.png for each scale, or end saveTo with a slash to keep Figma's name; several files need a folder. Figloo normally receives the file inside the page, so the browser saves nothing; if that fails it falls back to the browser's download and reports its path. The Figma tab must be visible. For many layers, such as every icon of a page, use export_assets.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `contextId` | string | yes |  |
| `ref` | string | yes | A ref returned earlier in this context |
| `format` | "svg" or "png" or "jpg" or "pdf" | no | Pick it for the project; without it the designer's export settings decide |
| `scale` | "0.5x" or "0.75x" or "1x" or "1.5x" or "2x" or "3x" or "4x" | no | Default 1x |
| `saveTo` | string | no | Path inside the project, for example src/assets/icons/close.svg or src/assets/icons/ |
| `overwrite` | boolean | no |  |

| Result field | Type |
|---|---|
| `contextId` | string |
| `ref` | string |
| `source` | "direct" or "download" |
| `files` | array of object with name, mimeType, bytes, savedTo, downloadPath, svg |
| `usedExistingSettings` | boolean |
| `userSelectionRestored` | boolean |

## export_assets

Export several layers of a context with Figma's Export button, one after another, and save their files into one folder of the project, such as every icon and image of a page. Pass refs, or a snapshot from snapshot_layer to export each of its layers with export settings (the outline's [export …] marks), optionally only those inside one layer with under; hidden layers are skipped. format and scale work as in export_asset, for every layer; without format each layer exports as the designer set it up. Files keep Figma's names; when this call would write one path twice, the later file gets its layer's ref added, such as Vector-570-14192.svg. Existing files are only replaced with overwrite: true. A call exports at most 50 layers and starts none after about 150 seconds; the layers it did not get to come back in remaining, to pass as refs in the next call. It stops early, with stoppedBy, when the Figma tab goes to the background, the user presses Stop or Esc on Figloo's overlay in Figma, or the browser waits for a Save dialog; other failures, such as a layer Figma hands no file over for, are listed in failed and the rest still export. Returns where each file went, not the files themselves. The Figma tab must be visible.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `contextId` | string | yes |  |
| `refs` | array of string | no | Refs returned earlier in this context; not combined with snapshot |
| `snapshot` | string | no | A snapshot id from snapshot_layer, of the context's file and page: export its layers with export settings |
| `under` | string | no | With snapshot: only that layer and the layers inside it |
| `saveTo` | string | yes | Folder inside the project, for example src/assets/icons/ |
| `format` | "svg" or "png" or "jpg" or "pdf" | no | Pick it for the project; without it the designer's export settings decide |
| `scale` | "0.5x" or "0.75x" or "1x" or "1.5x" or "2x" or "3x" or "4x" | no | Default 1x |
| `overwrite` | boolean | no |  |

| Result field | Type |
|---|---|
| `contextId` | string |
| `saved` | array of object with ref, source, usedExistingSettings, files |
| `failed` | array of object with ref, code, message |
| `skipped` | array of object with ref, reason |
| `remaining` | array of string |
| `stoppedBy` | object with code, message or null |
| `userSelectionRestored` | boolean |
| `elapsedMs` | number, at least 0 |

## snapshot_layer

Read a layer and everything inside it, for implementing a page: a screenshot, and for each layer its place, size, and all that inspect_nodes shows, saved as a snapshot that query_snapshot reads without Figma. Use it on the page's root, such as the frame the user selected (get_anchor). Instances count as one layer; read inside them with get_neighbors. A root snapshotted before can be passed with any context of the same file, even after the page reloaded; every ref of its snapshot then works in that context. Returns the screenshot, the snapshot id, and an outline with one line per layer: ref, type, name, x,y and width×height in design pixels from the root's top-left corner (? when Figma shows no place), the start of its text, and marks for hidden layers, instances with layers of their own, export settings, and parts of the inspection panel Figloo saw but could not read ([unreadable: …], counted in unreadableLayers: their values are missing, so check them in the screenshot or ask the user). A layer at (x, y) shows at image.rootInImage + (x, y) × image.scale in the screenshot. image.alignment says whether rootInImage was checked against the screenshot: confirmed, corrected (Figma reported a stale place), or unconfirmed (it may be off by a few dozen pixels; the outline's places, relative to the root, are not affected). A saved snapshot comes back without reading Figma until expiresAt; pass refresh: true when the user says the design changed. When the root was snapshotted before, changes counts the layers new, changed, and removed since that snapshot, names the removed ones, and the outline marks the others [new] or [changed: …] with what changed; query_snapshot with changed: true lists them. An expired snapshot is kept 30 days for this comparison. Reading takes about 40 s for 300 layers, for up to 2000 layers; a larger subtree fails and lists the root's children. One call reads for at most 3 minutes. When it runs out of time first, it returns complete: false with progress and no outline: call snapshot_layer again with the same contextId and ref, and it goes on where it stopped, until complete is true. The Figma tab must be on screen to start. Meanwhile Figma shows an overlay with the progress and a Stop button, and the user can use other windows; if the tab goes to the background, reading pauses and goes on when it is back, within the call's 3 minutes. The overlay keeps clicks, scrolling, and keys from Figma; to cancel, the user presses Stop or Esc on it, which puts the layers panel, the selection, and the view back. The user's selection is put back, and so are their zoom and place on the canvas when Figma's screen reader mirror is on (viewRestored), unless the user used Figma meanwhile or the tab is in the background when reading ends.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `contextId` | string | yes |  |
| `ref` | string | yes | A ref returned earlier in this context, outside instances, or the root of an earlier snapshot |
| `refresh` | boolean | no | Read Figma again even when a saved snapshot has not expired |

| Result field | Type |
|---|---|
| `contextId` | string |
| `snapshot` | string |
| `fileKey` | string |
| `page` | string or null |
| `rootRef` | string |
| `createdAt` | string |
| `expiresAt` | string |
| `fromCache` | boolean |
| `complete` | boolean |
| `changes` | object with since, added, changed, removed, removedLayers or null |
| `progress` | object with read, total |
| `layerCount` | integer, at least 1 |
| `image` | object with alignment, width, height, rootInImage, scale |
| `outline` | string |
| `outlineLayers` | integer, at least 0 |
| `nextCursor` | string or null |
| `unreadableLayers` | integer, at least 0 |
| `viewRestored` | boolean |
| `viewNote` | string |
| `elapsedMs` | number, at least 0 |

## query_snapshot

Look layers up in a snapshot from snapshot_layer. Reads the saved file only, so it needs no Figma tab and works after the page reloads. refs: those layers in full, up to 20: bounds with where they came from, hidden, export settings, and every inspection panel section as inspect_nodes returns them. Otherwise filter by text (in names and text content, ignoring case), type (such as Text, Instance, or Auto layout), under (only layers inside that ref), and changed (only layers new or changed since the previous snapshot of the root); filters combine, and none lists every layer. Matches come as outline lines, or in full with details: true, one page at a time; pass nextCursor for the next page. An expired snapshot fails; take a new one with snapshot_layer.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `snapshot` | string | yes | The snapshot id from snapshot_layer |
| `refs` | array of string | no | Layers to return in full; not combined with the filters |
| `text` | string | no |  |
| `type` | string | no |  |
| `under` | string | no | A ref in the snapshot |
| `changed` | boolean | no | Only layers new or changed since the previous snapshot of this root; none when there was no previous snapshot |
| `details` | boolean | no | Return matches in full instead of as outline lines |
| `cursor` | string | no | nextCursor from the previous page of the same query |

| Result field | Type |
|---|---|
| `snapshot` | string |
| `expiresAt` | string |
| `matched` | integer, at least 0 |
| `from` | integer, at least 1 |
| `outline` | string or null |
| `layers` | array of object with ref, name, type, depth, parentRef, position, siblingCount, hasChildren, hidden, bounds, sections, exports, exportsUnreadable or null |
| `missing` | array of string |
| `hasMore` | boolean |
| `nextCursor` | string or null |

## summarize_snapshot

Summarize the design values of a snapshot from snapshot_layer, to map them onto the project's tokens and components before writing code: colors with what they color (fill, text, border, shadow), text styles, auto layout gaps, padding sides, corner radii, border widths, shadows, and the instances it uses by name with each combination of their component properties. Figma names an instance after its component unless the designer renamed it. Reads the saved file only, like query_snapshot. Values are exactly as Figma shows them; a color is a hex code, or the name of a color style where the panel shows one. A value bound to a Figma variable, such as a gap bound to spacing/md, comes with the variable's name and is listed apart from the same value without one. Each value says how many layers use it and gives a few of their refs to look up with query_snapshot. Hidden layers are left out, and unreadableLayers counts layers whose values Figloo could not read. Long lists are cut to fit, the values fewest layers use first, and truncated says so; pass under to summarize one section.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `snapshot` | string | yes | The snapshot id from snapshot_layer |
| `under` | string | no | A ref in the snapshot: only that layer and the layers inside it |

| Result field | Type |
|---|---|
| `snapshot` | string |
| `expiresAt` | string |
| `layers` | integer, at least 0 |
| `hiddenSkipped` | integer, at least 0 |
| `unreadableLayers` | integer, at least 0 |
| `colors` | array of object with value, variable, count, refs, opacity, uses |
| `typography` | array of object with font, weight, style, size, lineHeight, letterSpacing, count, refs |
| `gaps` | array of object with value, variable, count, refs |
| `paddings` | array of object with value, variable, count, refs |
| `radii` | array of object with value, variable, count, refs |
| `borders` | array of object with value, variable, count, refs |
| `shadows` | array of object with properties, colors, count, refs |
| `components` | array of object with name, count, refs, variants |
| `truncated` | boolean |

## map_tokens

Put a snapshot's design values next to the tokens and components the project already has, before writing code. Reads the snapshot file and the project's files, never Figma. It scans the project directory, or path inside it, for named token definitions: CSS custom properties and SCSS or Less variables, design token JSON, theme objects in JavaScript and TypeScript such as a Tailwind config, iOS asset catalog colors and Swift Color, UIColor, and Font definitions, Android colors.xml and dimens.xml and Compose Color, dp, and TextStyle values, and Flutter Color and TextStyle values. Each color, text style (by size and weight, not font family), spacing value, and corner radius of the snapshot comes with up to three matches: exact, or near with what differs, such as a color difference (ΔE, where about 2.3 is just noticeable), an alpha, a pixel, or a weight. Each instance name comes with project components whose names share its words. A value bound to a Figma variable keeps the variable's name, and the token named like the variable comes first: exact when it holds the same value, near when it holds another. Use exact matches as they are; show near matches and unmatched values to the user before choosing a token or adding one. The scan reads at most 20,000 files in 15 seconds and skips dependencies, build output, and hidden folders; scanned.complete is false when it stopped early.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `snapshot` | string | yes | The snapshot id from snapshot_layer |
| `under` | string | no | A ref in the snapshot: only that layer and the layers inside it |
| `path` | string | no | A folder inside the project directory to scan instead of all of it |

| Result field | Type |
|---|---|
| `snapshot` | string |
| `expiresAt` | string |
| `scanned` | object with root, files, complete, tokens, sources |
| `colors` | array of object with value, opacity, variable, uses, count, refs, matches |
| `typography` | array of object with font, weight, size, lineHeight, count, refs, matches |
| `spacing` | array of object with value, variable, uses, count, refs, matches |
| `radii` | array of object with value, variable, count, refs, matches |
| `components` | array of object with name, count, refs, candidates |
| `unmatched` | object with colors, typography, spacing, radii, components |
| `truncated` | boolean |

## survey_frames

Survey many frames at once for an overview, before choosing which to snapshot: when a request spans several frames, such as a new app, a new feature, or a redesign. Returns text in parts: each frame's ref, name, size, and how many layers, instances, and text layers it holds, the instances it uses most, the start of its text, and how long its snapshot would take; frames grouped by the start of their names, which usually names a flow; sections; the notes designers wrote on the canvas, in full; the components used across frames, with names that may mean one component; and what is worth a look: layers named like components that are not instances (maybe detached), pasted screenshots, frames whose layer names are mostly auto-named, and hidden frames. It reads the layers panel and selects each frame once for its size; it does not read colors, text styles, or spacing: snapshot_layer reads those, for the frames you pick. Agree on the scope with the user first. Without refs it surveys every layer directly on the context's page, in sections too; with refs, those frames, a section standing for the frames in it. It never switches Figma pages. A page of 70 frames holding 7,600 layers took about 30 s. One call works for at most 3 minutes and returns complete: false and no overview when layers are left: call survey_frames again with the same contextId and refs to go on. The survey is saved and comes back without reading Figma until expiresAt; pass refresh: true when the user says the design changed. The Figma tab must be on screen to start; Figma shows an overlay with a Stop button meanwhile, and the user's selection is put back. Every ref the survey names works in this context.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `contextId` | string | yes |  |
| `refs` | array of string | no | Frames or sections returned earlier in this context; omit for every layer on the page |
| `refresh` | boolean | no | Read Figma again even when a saved survey has not expired |

| Result field | Type |
|---|---|
| `contextId` | string |
| `survey` | string |
| `fileKey` | string |
| `page` | string or null |
| `createdAt` | string |
| `expiresAt` | string |
| `fromCache` | boolean |
| `complete` | boolean |
| `progress` | object with surveyed, total |
| `counts` | object with frames, notes, sections, other, layers |
| `overview` | string |
| `truncated` | boolean |
| `userSelectionRestored` | boolean |
| `elapsedMs` | number, at least 0 |

## survey_thumbnails

Contact sheets of the frames of a survey from survey_frames, to see what the screens look like before choosing which to snapshot: 12 frames to an image, each under its #n from the survey's overview. Use it when names say too little, for example for frames the overview marks as mostly auto-named, or to compare frames that look alike by name; pass frames to take only those, or omit it for every frame. Each frame is captured as capture does, about 2 s a frame, so the Figma tab must stay on screen and Figma's view moves from frame to frame meanwhile; tell the user before. Figma shows an overlay that keeps clicks and keys from it until the call ends, and Stop or Esc on it ends the call early. The user's selection is put back after each frame and their zoom and place on the canvas at the end. One call works for at most 3 minutes; frames it did not get to come back as remaining: pass them as frames to go on. A frame that cannot be captured is listed in failed and the others go on; stoppedBy says what ended a call early, such as the user pressing Stop. The sheets are for recognizing screens and layouts; read exact values from a snapshot.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `contextId` | string | yes |  |
| `survey` | string | yes | The survey id from survey_frames, of the page this context is on |
| `frames` | array of integer, at least 1 | no | Frame numbers (#n) from the survey's overview; omit for every frame |

| Result field | Type |
|---|---|
| `contextId` | string |
| `survey` | string |
| `sheets` | array of object with frames, width, height |
| `captured` | array of integer, at least 1 |
| `remaining` | array of integer, at least 1 |
| `failed` | array of object with n, code, message |
| `stoppedBy` | object with code, message or null |
| `userSelectionRestored` | boolean |
| `viewRestored` | boolean |
| `elapsedMs` | number, at least 0 |

## list_comments

List the comment threads of the Figma file open in a tab, as Figma's Comments panel shows them: by default the unresolved threads of the page shown, in the panel's order. Off until the user turns it on, since comments are other people's words: without that, it fails with COMMENTS_DISABLED, whose hint says how. Each thread gives its number (#29), page, the time as Figma shows it ("2 days ago"), its full text, its number of replies, and whether it is unread; the author field is "Author 1", "Author 2" unless authors: true asks for names, but the text comes as written, with any @mention or name in it. Unread counts threads; the count on Figma's Comment tool also counts unread replies, so it can be higher. It does not read the replies, resolved threads, or which frame or layer a comment is on. It only reads: it never opens a thread, replies, or resolves, and nothing is saved. To read, Figloo opens the Comments tab of the right sidebar, which puts Figma in Comment mode, and then switches back to the user's tab and tool; the Figma tab must be on screen, and Figma shows an overlay with a Stop button meanwhile. Comments are feedback other people wrote, with their names: quote them as comments with their number, ask the user before changing the implementation for one, and ask for names with authors: true only when the user wants them. Needs a signed-in session and Figma's English UI. Takes a tabId, not a contextId.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `tabId` | integer | yes | Figma tab: the tabId in the prompt the user pasted, or one from get_status |
| `scope` | "page" or "file" | no | "page" (default): threads on the page Figma shows; "file": every thread the panel lists |
| `limit` | integer 1 to 200 | no | Most threads to return, default 50 |
| `authors` | boolean | no | true: the authors' names as Figma shows them; default false: "Author 1", "Author 2", the same within one call |

| Result field | Type |
|---|---|
| `tabId` | integer |
| `fileKey` | string |
| `page` | string or null |
| `scope` | "page" or "file" |
| `threads` | array of object with number, page, author, time, text, replies, unread |
| `unread` | integer, at least 0 |
| `complete` | boolean |
| `truncated` | boolean |
| `unreadable` | integer, at least 0 |
| `resolvedIncluded` | boolean or string |
| `restored` | object with tab, tool, view, selection |
| `uiOps` | integer, at least 0 |
| `elapsedMs` | number, at least 0 |

## release_context

Forget an exploration context and the refs it returned.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `contextId` | string | yes |  |

| Result field | Type |
|---|---|
| `released` | boolean |

## Error codes

An error result is `{ error: { code, message, hint, category, retry } }`. `retry` says whether calling the same tool again can help: `yes` as it is, perhaps after a short wait; `after_user` once the user did what the hint asks; `no` without a different call first.

| Code | Category | Retry | Hint |
|---|---|---|---|
| `BAD_MESSAGE` | request | no | Figloo could not read a message between its parts; ask the user to report it with the Diagnostics from the Figloo popup. |
| `BUDGET_EXCEEDED` | figma_ui | yes | The operation ran out of its time or UI budget; narrow the request or retry. |
| `BUSY` | connection | yes | Another operation is running in this tab, or Figloo is working for another agent session (the message names it); retry after a few seconds. |
| `COMMENTS_DISABLED` | user_action | after_user | Reading comments is off by default, since comments are other people's words and names and go to the agent and its model provider. Ask the user whether to turn it on: they add "comments": true to ~/.figloo/config.json, and the next call reads it. |
| `CONTEXT_EXPIRED` | context | no | The Figma tab reloaded or switched files; call get_anchor again. |
| `CONTEXT_NOT_FOUND` | context | no | The context was released or expired; call get_anchor again. |
| `EXPORT_BLOCKED` | export | after_user | Figma handed over no file and the browser started no download. If the browser blocked repeated downloads from figma.com, ask the user to allow them in the site settings, then retry. |
| `EXPORT_PENDING` | export | after_user | The browser is waiting to save the export, probably behind a Save dialog. Ask the user to confirm it, or to turn off asking where to save each file. |
| `INSIDE_INSTANCE` | snapshot | no | Layers inside an instance get new IDs when the page reloads, so a snapshot needs a root outside instances: use the instance itself or a layer above it. |
| `INTERNAL` | internal | no | Something failed inside Figloo; the message says what. Ask the user to report it with the Diagnostics from the Figloo popup if it happens again. |
| `INVALID_ARGUMENT` | request | no | Check the tool's parameters against its description. |
| `INVALID_CURSOR` | context | no | Pass nextCursor exactly as returned, with the same contextId, ref, and relation. |
| `LAYER_HIDDEN` | export | no | Figma exports nothing for a hidden layer or one inside a hidden layer. Leave it out, or ask the user whether it should be shown in Figma. |
| `NODE_NOT_FOUND` | context | no | The layer is no longer in the layers panel; call get_anchor again. |
| `NOT_CONNECTED` | connection | after_user | Call get_status for setup steps. |
| `NO_SELECTION` | user_action | after_user | Ask the user to select the layers to work on in Figma, then call get_anchor again. |
| `PAGE_CHANGED` | context | no | The user switched to another Figma page; call get_anchor again. |
| `PROTOCOL_MISMATCH` | compatibility | after_user | The extension and this server speak different bridge protocol versions. Call get_status, which says which one the user should update. |
| `SAVE_REFUSED` | filesystem | no | saveTo must be a path inside the project directory, and existing files are only replaced with overwrite: true. |
| `SNAPSHOT_EXPIRED` | snapshot | no | Take a new snapshot with snapshot_layer, which needs a contextId from get_anchor or explore_page. |
| `SNAPSHOT_INCOMPLETE` | snapshot | no | Call snapshot_layer again with the same root until it returns complete: true; each call reads on where the last one stopped. |
| `SNAPSHOT_NOT_FOUND` | snapshot | no | Pass the snapshot id exactly as snapshot_layer returned it; without one, take a snapshot with snapshot_layer. |
| `SUBTREE_TOO_LARGE` | snapshot | no | Snapshot a smaller root: call snapshot_layer on one of the children listed in the message, or on a layer further down. |
| `SURVEY_INCOMPLETE` | snapshot | no | Call survey_frames again with the same contextId and refs until it returns complete: true. |
| `SURVEY_NOT_FOUND` | snapshot | no | Pass the survey id exactly as survey_frames returned it; an expired survey is gone, so call survey_frames again. |
| `TAB_IN_BACKGROUND` | user_action | after_user | Ask the user to bring the Figma tab to the front (visible on screen, it may sit beside other windows), then retry. Reading pages, the selection, and already expanded layers still works from the background. |
| `TAB_NOT_FOUND` | context | no | Call get_status to list the open Figma tabs and their tabId. |
| `TIMEOUT` | connection | yes | The Figma tab did not answer in time; call get_status. |
| `UI_NOT_READY` | figma_ui | no | Call get_status to see what the Figma tab can do right now. |
| `UNAUTHORIZED` | connection | after_user | The extension's pairing token does not match this server's. Ask the user to run figloo-mcp pair and paste the token and port into the extension's options page. |
| `UNKNOWN_REF` | context | no | Pass a ref returned earlier in this context. |
| `USER_INTERRUPTED` | user_action | after_user | The user stopped the operation with Stop or Esc on Figloo's overlay in Figma, or used Figma during it. Check with the user before retrying. |
