// Structure dump of Figma's comments UI, for keeping Figloo's selectors and test fixtures in step with
// Figma without copying anyone's comments. Paste the whole file into the DevTools Console of a Figma tab
// (Chrome may ask you to type "allow pasting" first) and press Enter. It reads the page and changes
// nothing: no clicks, no keys, no scrolling.
//
// It prints JSON built from an allowlist: tags, class names, attribute names, a few fixed attribute values
// (role, data-testid, aria-hidden and the like), sizes and positions, and counts. Every other value becomes
// its length, such as "<len:12>"; text becomes "<text:N>", or the name of a known English pattern such as
// "<replies:N>" or "<time>"; aria-labels give only which known pattern they match and the lengths of their
// parts. Comment text, author names, avatar URLs, comment IDs, page and file names never appear in it.
// Read the output yourself before sharing it.
//
// It covers the Comments tab of the right sidebar (open it first to get the panel and its rows), the
// comment pins on the canvas inside <clustered-pins> and its shadow root, the older pin container, and the
// toolbar's "Comment (N unread)". apps/extension/test/comments-structure.test.ts checks that planted
// strings never reach the output.
//
// The output stays small by default: of the panel it gives the first two cards in full and the elements
// between the panel and the first card, not the whole panel tree, which came to about 157 kB for 17 rows
// on 2026-12-10, too much for DevTools to copy. For the whole tree, run `figlooDumpPanel = true` first.
(() => {
  const doc = document;
  const view = doc.defaultView;
  const MAX_NODES = 4000;
  const MAX_DEPTH = 60;
  /** Rows, pins, and other runs of alike siblings: how many to show in full before only counting. */
  const ALIKE_SHOWN = 4;
  /** Cards of the panel given in full when the whole panel tree is left out. */
  const CARDS_SHOWN = 2;
  const FULL_PANEL = view.figlooDumpPanel === true;
  /** Attributes whose values are fixed by Figma's code, kept when they look like a short token. */
  const TOKEN_ATTRS = new Set([
    "role", "data-testid", "aria-hidden", "aria-selected", "aria-expanded", "aria-pressed", "aria-checked",
    "aria-haspopup", "aria-disabled", "aria-level", "aria-orientation", "aria-live", "aria-modal", "type", "tabindex",
    "dir", "draggable", "contenteditable", "data-card-main-action", "data-fullscreen-intercept", "slot", "part", "loading",
  ]);
  /** Labels and texts that are Figma's own words, kept as they are. */
  const FIXED_WORDS = new Set([
    "Comments", "Properties", "Design", "Prototype", "Inspect", "Comment", "Comments panel", "Comments on canvas",
    "Create new comment", "Search for comments", "Sort/Filter", "Settings", "Right sidebar", "Left sidebar", "Close",
    "Resolve", "Resolved", "Unread", "Reply", "Replies", "More", "More options", "Show resolved comments",
    "Only your threads", "Mark all as read", "Sort by date", "Sort by unread", "Sort by page", "Editor", "Move",
    "Hand tool", "Figma Design", "·", "…", "•", ",",
  ]);
  /** Where a known label pattern begins; the rest is split at ", " and given as lengths. */
  const LABEL_PREFIXES = ["Select comment by ", "Comment by ", "Open comment by ", "Comment thread by ", "Reply by "];
  const STYLE_PROPS = new Set([
    "transform", "position", "top", "left", "right", "bottom", "width", "height", "inset", "visibility", "display",
    "opacity", "overflow", "overflow-y", "z-index", "pointer-events", "contain", "will-change",
  ]);
  const TIME = /^(just now|now|yesterday|\d+\s*(s|m|h|d|w|mo|y|sec|secs|second|seconds|min|mins|minute|minutes|hour|hours|day|days|week|weeks|month|months|year|years)(\s+ago)?)$/i;
  const REPLIES = /^(\d+)\s+(reply|replies)$/i;
  const THREAD_NUMBER = /^#\d+(\s*·\s*([\s\S]*))?$/;
  const TOOLBAR_UNREAD = /^Comment \((\d+) unread\)$/;

  const len = (value) => `<len:${String(value).length}>`;
  /** Lowercase tokens such as "button" or "comment-pin", without long runs of digits that could be IDs. */
  const token = (value) => /^[a-z0-9]+([-_][a-z0-9]+)*$/.test(value) && value.length <= 48 && !/\d{4,}/.test(value);
  const className = (name) => (/^[a-z][a-z0-9_]*(-{1,2}[A-Za-z0-9_]+)*$/.test(name) && name.length <= 96 && !/\d{6,}/.test(name) ? name : len(name));
  const attrName = (name) => (/^[a-z][a-z0-9-]{0,48}$/.test(name) ? name : `<attr:${name.length}>`);

  function label(value) {
    if (FIXED_WORDS.has(value)) return value;
    const unread = TOOLBAR_UNREAD.exec(value);
    if (unread) return { pattern: "Comment (N unread)", unread: Number(unread[1]) };
    const prefix = LABEL_PREFIXES.find((p) => value.startsWith(p));
    let rest = prefix ? value.slice(prefix.length) : value;
    const out = { pattern: prefix ? `${prefix}…` : null };
    const replies = /, (\d+) (reply|replies)$/.exec(rest);
    if (replies) {
      out.replies = Number(replies[1]);
      out.repliesForm = replies[2];
      rest = rest.slice(0, replies.index);
    }
    if (rest.endsWith(", Unread comment thread")) {
      out.unread = true;
      rest = rest.slice(0, -", Unread comment thread".length);
    } else if (prefix) out.unread = false;
    out.parts = rest.split(", ").map((part) => part.length);
    return out;
  }

  function text(value) {
    const trimmed = value.trim();
    if (!trimmed) return value.length ? `<space:${value.length}>` : "<empty>";
    if (FIXED_WORDS.has(trimmed)) return trimmed;
    const replies = REPLIES.exec(trimmed);
    if (replies) return `<replies:${replies[1]} ${replies[2]}>`;
    if (TIME.test(trimmed)) return "<time>";
    const number = THREAD_NUMBER.exec(trimmed);
    if (number) return number[1] ? `<#n · page:${number[2].length}>` : "<#n>";
    return `<text:${trimmed.length}>`;
  }

  function style(el) {
    const out = {};
    for (let i = 0; i < el.style.length; i += 1) {
      const prop = el.style[i];
      const value = el.style.getPropertyValue(prop);
      if (!STYLE_PROPS.has(prop)) out[attrName(prop)] = len(value);
      else if (/url|var\(|["']/i.test(value) || !/^[-a-z0-9.%(),\s]{0,120}$/i.test(value)) out[prop] = len(value);
      else out[prop] = value;
    }
    return out;
  }

  function attrs(el) {
    const out = {};
    for (const { name, value } of el.attributes) {
      if (name === "class") continue;
      if (name === "style") out.style = style(el);
      else if (name === "aria-label" || name === "aria-placeholder" || name === "placeholder") out[name] = label(value);
      else if (TOKEN_ATTRS.has(name)) out[name] = value === "" || token(value) ? value : len(value);
      else out[attrName(name)] = value === "" ? "" : len(value);
    }
    return out;
  }

  const rect = (el) => {
    const r = el.getBoundingClientRect();
    return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
  };
  const signature = (el) => `${el.tagName}.${el.getAttribute("class") ?? ""}`;

  let nodes = 0;
  let cut = false;
  function dump(node, depth) {
    if (node.nodeType === 3) return text(node.nodeValue ?? "");
    if (node.nodeType !== 1) return null;
    nodes += 1;
    if (nodes > MAX_NODES || depth > MAX_DEPTH) {
      cut = true;
      return "<cut>";
    }
    const el = node;
    const out = { tag: el.tagName.toLowerCase() };
    const classes = [...el.classList].map(className);
    if (classes.length) out.class = classes.join(" ");
    const a = attrs(el);
    if (Object.keys(a).length) out.attrs = a;
    out.rect = rect(el);
    if (el.shadowRoot) out.shadow = { mode: el.shadowRoot.mode, styleRules: shadowRules(el.shadowRoot), children: children(el.shadowRoot, depth + 1) };
    const kids = children(el, depth + 1);
    if (kids.length) out.children = kids;
    return out;
  }

  function children(parent, depth) {
    const out = [];
    let run = 0;
    let previous = null;
    let skipped = 0;
    for (const child of parent.childNodes) {
      if (child.nodeType === 8) continue;
      if (child.nodeType === 1 && ["STYLE", "SCRIPT", "LINK"].includes(child.tagName)) {
        out.push({ tag: child.tagName.toLowerCase(), size: len(child.textContent ?? "") });
        continue;
      }
      const sig = child.nodeType === 1 ? signature(child) : null;
      run = sig !== null && sig === previous ? run + 1 : 0;
      previous = sig;
      if (run >= ALIKE_SHOWN) {
        skipped += 1;
        continue;
      }
      if (skipped) {
        out.push({ alikeNotShown: skipped });
        skipped = 0;
      }
      const dumped = dump(child, depth);
      if (dumped !== null) out.push(dumped);
    }
    if (skipped) out.push({ alikeNotShown: skipped });
    return out;
  }

  /** Rules in a shadow root that set visibility or opacity, which decide whether hiding the host hides the pins. */
  function shadowRules(root) {
    const sheets = [...(root.adoptedStyleSheets ?? []), ...[...root.querySelectorAll("style")].map((s) => s.sheet).filter(Boolean)];
    const out = [];
    for (const sheet of sheets) {
      let rules;
      try {
        rules = [...sheet.cssRules];
      } catch {
        out.push("<unreadable sheet>");
        continue;
      }
      for (const rule of rules) {
        const set = ["visibility", "opacity"].filter((prop) => rule.style?.getPropertyValue(prop));
        if (!set.length) continue;
        const selector = /^[\w\s.#:>*,+~()[\]="'-]{0,200}$/.test(rule.selectorText ?? "") && !/\d{6,}/.test(rule.selectorText) ? rule.selectorText : len(rule.selectorText ?? "");
        out.push({ selector, ...Object.fromEntries(set.map((prop) => [prop, rule.style.getPropertyValue(prop)])) });
      }
    }
    return out;
  }

  const all = (root, selector) => [...root.querySelectorAll(selector)];
  const pinHosts = all(doc, "clustered-pins");
  const pins = pinHosts.flatMap((host) => (host.shadowRoot ? all(host.shadowRoot, "figma-pinnable-comment-pin") : []));
  const panel = doc.querySelector('[aria-label="Comments panel"]');
  const rows = panel ? all(panel, "button[data-card-main-action]") : [];
  const rowLabels = rows.map((row) => label(row.getAttribute("aria-label") ?? ""));
  const unreadLabel = all(doc, "[aria-label]").map((el) => TOOLBAR_UNREAD.exec(el.getAttribute("aria-label")) ?? null).find(Boolean);
  const sidebar = doc.querySelector('[role="region"][aria-label="Right sidebar"]');
  const tabs = sidebar ? all(sidebar, '[role="tab"]') : [];
  const outer = all(doc, '[class*="comments_view--outerAnchorContainer"]');
  const scrollers = panel ? [panel, ...all(panel, "*")].filter((el) => el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(view.getComputedStyle(el).overflowY)) : [];
  const rowTexts = rows.map((row) => {
    const card = row.closest('[class*="cardRoot"]') ?? row;
    const out = [];
    const walker = doc.createTreeWalker(card, 4);
    while (walker.nextNode()) out.push(text(walker.currentNode.nodeValue ?? ""));
    return out;
  });

  /** The elements from the panel down to `el`, each without its children. */
  function path(el, top) {
    const out = [];
    for (let at = el.parentElement; at && at !== top; at = at.parentElement) {
      const shallow = { tag: at.tagName.toLowerCase() };
      const classes = [...at.classList].map(className);
      if (classes.length) shallow.class = classes.join(" ");
      const a = attrs(at);
      if (Object.keys(a).length) shallow.attrs = a;
      shallow.rect = rect(at);
      shallow.childElements = at.children.length;
      out.unshift(shallow);
    }
    return out;
  }
  const cardOf = (row) => row.closest('[class*="cardRoot"]') ?? row;

  const result = {
    dump: "figloo comments-structure 2",
    fullPanel: FULL_PANEL,
    uiLanguage: doc.documentElement.lang || null,
    counts: {
      toolbarUnread: unreadLabel ? Number(unreadLabel[1]) : null,
      sidebarTabs: tabs.map((tab) => ({ text: text(tab.textContent ?? ""), selected: tab.getAttribute("aria-selected") === "true" })),
      commentsPanelOpen: Boolean(panel),
      rows: rows.length,
      unreadRows: rowLabels.filter((l) => l.unread).length,
      rowsWithReplies: rowLabels.filter((l) => l.replies > 0).length,
      repliesForms: [...new Set(rowLabels.map((l) => l.repliesForm).filter(Boolean))],
      rowsWithoutKnownLabel: rowLabels.filter((l) => l.pattern !== "Select comment by …").length,
      listElements: panel ? all(panel, 'ul, ol, li, [role="list"], [role="listitem"]').length : 0,
      scrollers: scrollers.map((el) => ({ tag: el.tagName.toLowerCase(), scrollHeight: el.scrollHeight, clientHeight: el.clientHeight })),
      pinHosts: pinHosts.length,
      pinHostsWithOpenShadow: pinHosts.filter((host) => host.shadowRoot).length,
      pins: pins.length,
      pinsOutsideShadow: all(doc, "figma-pinnable-comment-pin").length,
      pinVisibility: [...new Set(pins.map((pin) => view.getComputedStyle(pin).visibility))],
      oldPinContainers: outer.length,
      oldPinContainerChildren: outer.map((el) => el.children.length),
    },
    rows: rows.map((row, i) => ({ label: rowLabels[i], texts: rowTexts[i], rect: rect(row) })),
    panel: panel && FULL_PANEL ? dump(panel, 0) : null,
    panelToFirstCard: panel && rows.length ? path(cardOf(rows[0]), panel) : null,
    cards: rows.slice(0, CARDS_SHOWN).map((row) => dump(cardOf(row), 0)),
    pins: pinHosts.map((host) => dump(host, 0)),
    oldPinContainers: outer.map((el) => dump(el, 0)),
    commentsOnCanvas: all(doc, '[aria-label="Comments on canvas"]').map((el) => dump(el, 0)),
  };
  result.cut = cut;
  console.log(JSON.stringify(result, null, 1));
  return `figloo comments-structure: ${rows.length} rows, ${pins.length} pins${cut ? ", cut short" : ""}${FULL_PANEL ? ", whole panel tree" : ""}. Read the JSON above before sharing it.`;
})();
