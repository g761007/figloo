// @vitest-environment happy-dom
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ListCommentsParams } from "@figloo/protocol";
import { beforeEach, describe, expect, it } from "vitest";
import { Explorer } from "../src/adapter/ops.js";

function repoRoot(): string {
  let dir = process.cwd();
  while (!existsSync(join(dir, "pnpm-workspace.yaml"))) {
    const up = dirname(dir);
    if (up === dir) throw new Error("repository root not found");
    dir = up;
  }
  return dir;
}

const LAYERS = readFileSync(join(repoRoot(), "tests/fixtures/figma-layers-panel.html"), "utf8");
const COMMENTS = readFileSync(join(repoRoot(), "tests/fixtures/figma-comments-panel.html"), "utf8");
const FILE_URL = "https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/Sample-App?node-id=873-45095";
const PARAMS: ListCommentsParams = { scope: "file", limit: 50, authors: true };

interface Page {
  sidebar: Element;
  panel: Element;
  tab: (name: string) => HTMLElement;
  pressed: () => string[];
  clicks: Record<string, number>;
}

/**
 * The layers panel fixture with the comments fixture added, made to behave like Figma: the Comments
 * tab shows the panel and switches the tool to Comment; the Properties tab hides the panel and, with
 * `figmaRestoresMove`, goes back to Move by itself; a toolbar button presses that tool.
 */
function setUp({ start = "Properties", tool = "Move", figmaRestoresMove = false }: { start?: string; tool?: string; figmaRestoresMove?: boolean } = {}): Page {
  document.documentElement.innerHTML = new DOMParser().parseFromString(LAYERS, "text/html").documentElement.innerHTML;
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(FILE_URL);
  for (const child of [...new DOMParser().parseFromString(COMMENTS, "text/html").body.children]) document.body.append(document.importNode(child, true));
  const sidebar = document.querySelector('[aria-label="Right sidebar"]')!;
  const panel = sidebar.querySelector('[aria-label="Comments panel"]')!;
  const tools = [...document.querySelectorAll('[role="toolbar"] button')];
  const press = (name: string) => tools.forEach((el) => el.setAttribute("aria-pressed", String(el.getAttribute("aria-label")!.startsWith(name))));
  const tab = (name: string) => [...sidebar.querySelectorAll<HTMLElement>('[role="tab"]')].find((el) => el.textContent === name)!;
  const select = (name: string) => {
    for (const el of sidebar.querySelectorAll('[role="tab"]')) el.setAttribute("aria-selected", String(el.textContent === name));
    if (name === "Comments") sidebar.append(panel);
    else panel.remove();
  };
  const clicks: Record<string, number> = {};
  const count = (name: string) => (clicks[name] = (clicks[name] ?? 0) + 1);
  tab("Comments").addEventListener("click", () => {
    count("Comments");
    select("Comments");
    press("Comment");
  });
  tab("Properties").addEventListener("click", () => {
    count("Properties");
    select("Properties");
    if (figmaRestoresMove) press("Move");
  });
  for (const el of tools) {
    el.addEventListener("click", () => {
      count(el.getAttribute("aria-label")!.split(" (")[0]!);
      press(el.getAttribute("aria-label")!);
    });
  }
  select(start);
  press(tool);
  return { sidebar, panel, tab, pressed: () => tools.filter((el) => el.getAttribute("aria-pressed") === "true").map((el) => el.getAttribute("aria-label")!), clicks };
}

const selectedTab = (page: Page) => page.sidebar.querySelector('[role="tab"][aria-selected="true"]')?.textContent;

describe("the comments fixture", () => {
  /** Placeholder words, relative times, and Figma's own English; nothing else may appear in a fixture's texts and labels. */
  const VOCABULARY = [
    /Select comment by /g,
    /Unread comment thread/g,
    /\b\d+ (reply|replies)\b/g,
    /Comment \(\d+ unread\)/g,
    /#\d+ · /g,
    /\bTester [A-Z]\b/g,
    /\bPage \d+\b/g,
    /\bSample( [a-z]+)*( \d+)?/g,
    /\b(just now|\d+ (days?|weeks?) ago)\b/g,
    /\b(Comments panel|Comments|Properties|Search for comments|Sort\/Filter|Settings|Right sidebar|Editor|Move|Hand tool)\b/g,
    /\b\d+\b/g,
  ];
  const leftover = (value: string) => VOCABULARY.reduce((rest, pattern) => rest.replace(pattern, ""), value).replace(/[\s,.·…()]/g, "");

  it("holds only placeholder words, no URLs, and no comment IDs", () => {
    const doc = new DOMParser().parseFromString(COMMENTS, "text/html");
    const values: string[] = [];
    const walker = doc.createTreeWalker(doc.body, 0x4);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) values.push(node.nodeValue ?? "");
    for (const el of doc.body.querySelectorAll("*")) {
      for (const name of ["aria-label", "placeholder", "title", "alt"]) {
        const value = el.getAttribute(name);
        if (value !== null) values.push(value);
      }
    }
    expect(values.filter((value) => leftover(value) !== "")).toEqual([]);
    expect(COMMENTS).not.toMatch(/http|\d{10}/);
  });
});

describe("list_comments on the hand-written panel", () => {
  let page: Page;
  beforeEach(() => {
    page = setUp();
  });

  it("reads number, page, author, time, the full text with its lines and list items, replies, and unread", async () => {
    const result = await new Explorer("p", document, window).listComments(PARAMS);
    expect(result.threads).toEqual([
      { number: 31, page: "Page 1", author: "Tester A", time: "2 days ago", text: "Sample feedback 1\nSample feedback 2", replies: 3, unread: true },
      { number: 30, page: "Page 1", author: "Tester B", time: "1 week ago", text: "Sample list intro\n• Sample item 1\n• Sample item 2", replies: 1, unread: false },
      { number: 29, page: "Page 2", author: "Tester A", time: "3 weeks ago", text: "Sample feedback 3", replies: 0, unread: false },
      expect.objectContaining({ number: 28, author: "Tester C", time: "just now", replies: 0, unread: true }),
    ]);
    // The whole text, though the panel cuts it to three lines on screen.
    expect(result.threads[3]!.text).toMatch(/to the end 4$/);
    expect(result).toMatchObject({ unreadable: 1, leftOut: 0, outOfScope: 0, complete: true, resolvedIncluded: "unknown", toolbarUnread: 2 });
    expect(result.identity.page).toBe("Page 1");
  });

  it("keeps the shown page's threads for scope page, and counts the others", async () => {
    const result = await new Explorer("p", document, window).listComments({ ...PARAMS, scope: "page" });
    expect(result.threads.map((thread) => thread.number)).toEqual([31, 30, 28]);
    expect(result.outOfScope).toBe(1);
  });

  it("returns at most limit threads and says how many it left out", async () => {
    const result = await new Explorer("p", document, window).listComments({ ...PARAMS, scope: "page", limit: 2 });
    expect(result.threads.map((thread) => thread.number)).toEqual([31, 30]);
    expect(result.leftOut).toBe(1);
  });

  it("names no author with authors false, giving placeholders that stay the same within the call", async () => {
    const result = await new Explorer("p", document, window).listComments({ ...PARAMS, authors: false });
    expect(result.threads.map((thread) => thread.author)).toEqual(["Author 1", "Author 2", "Author 1", "Author 3"]);
    expect(JSON.stringify(result)).not.toMatch(/Tester/);
  });

  it("fails with UI_NOT_READY, naming the English UI, when it can read none of the rows", async () => {
    for (const meta of page.panel.querySelectorAll('[class*="--meta--"]')) meta.remove();
    await expect(new Explorer("p", document, window).listComments(PARAMS)).rejects.toMatchObject({ code: "UI_NOT_READY", message: expect.stringMatching(/English/) });
    expect(selectedTab(page)).toBe("Properties");
    expect(page.pressed()).toEqual(["Move"]);
  });

  it("returns no threads for an empty panel", async () => {
    for (const card of page.panel.querySelectorAll('[class*="cardRoot"]')) card.remove();
    const result = await new Explorer("p", document, window).listComments(PARAMS);
    expect(result).toMatchObject({ threads: [], unreadable: 0, complete: true, leftOut: 0 });
  });

  it("tells a guest to sign in, and a signed-in session that Figma may have changed, when there is no Comments tab", async () => {
    page.tab("Comments").remove();
    await expect(new Explorer("p", document, window).listComments(PARAMS)).rejects.toMatchObject({ code: "UI_NOT_READY", message: expect.stringMatching(/may have changed/) });
    document.body.insertAdjacentHTML("beforeend", '<button data-testid="google-btn">Continue with Google</button>');
    await expect(new Explorer("p", document, window).listComments(PARAMS)).rejects.toMatchObject({ code: "UI_NOT_READY", message: expect.stringMatching(/guest sessions have none, so sign in/) });
  });
});

describe("what list_comments puts back", () => {
  it("switches back to the user's tab and clicks the tool they had when Figma stays in Comment mode", async () => {
    const page = setUp({ tool: "Hand tool" });
    const result = await new Explorer("p", document, window).listComments(PARAMS);
    expect(selectedTab(page)).toBe("Properties");
    expect(page.pressed()).toEqual(["Hand tool"]);
    expect(page.clicks).toEqual({ Comments: 1, Properties: 1, "Hand tool": 1 });
    expect(result.restored).toEqual({ tab: true, tool: true, view: true, selection: true });
    expect(page.panel.isConnected).toBe(false);
  });

  it("clicks no tool when Figma goes back to Move by itself", async () => {
    const page = setUp({ figmaRestoresMove: true });
    await new Explorer("p", document, window).listComments(PARAMS);
    expect(page.pressed()).toEqual(["Move"]);
    expect(page.clicks).toEqual({ Comments: 1, Properties: 1 });
  });

  it("switches nothing when the Comments tab is already open, and leaves Comment mode on", async () => {
    const page = setUp({ start: "Comments", tool: "Comment" });
    const result = await new Explorer("p", document, window).listComments(PARAMS);
    expect(result.threads).toHaveLength(4);
    expect(page.clicks).toEqual({});
    expect(selectedTab(page)).toBe("Comments");
    expect(page.pressed()).toEqual(["Comment (2 unread)"]);
  });

  it("puts back the tab and the tool after Stop, and reports USER_INTERRUPTED", async () => {
    const page = setUp();
    const explorer = new Explorer("p", document, window);
    // Stop is pressed as the panel shows.
    page.tab("Comments").addEventListener("click", () => explorer.lock.root.querySelector("button")!.click());
    stretch(page.panel, { batches: 4, newRows: true });
    await expect(explorer.listComments(PARAMS)).rejects.toMatchObject({ code: "USER_INTERRUPTED" });
    expect(selectedTab(page)).toBe("Properties");
    expect(page.pressed()).toEqual(["Move"]);
  });

  it("does not switch back when the user left the Comments tab meanwhile", async () => {
    const page = setUp();
    const explorer = new Explorer("p", document, window);
    const second = document.createElement("button");
    second.setAttribute("role", "tab");
    second.setAttribute("aria-selected", "false");
    second.textContent = "Settings";
    page.tab("Properties").after(second);
    page.tab("Comments").addEventListener("click", () => {
      page.tab("Comments").setAttribute("aria-selected", "false");
      second.setAttribute("aria-selected", "true");
    });
    const result = await explorer.listComments(PARAMS);
    expect(page.clicks.Properties).toBeUndefined();
    expect(result.restored.tab).toBe(false);
  });
});

/**
 * Makes the panel's scroller hold more rows than it draws: each scroll draws `batch` rows of the
 * next part, after the rows already there, as a virtualized list would. With `newRows`, the parts
 * are new threads on Page 2; without, the same rows again.
 */
function stretch(panel: Element, { batches, newRows, endless = false }: { batches: number; newRows: boolean; endless?: boolean }): { scrolls: () => number } {
  const scroller = panel.querySelector<HTMLElement>('[class*="scroller"]')!;
  const list = scroller.firstElementChild!;
  const template = list.querySelector('[class*="cardRoot"]')!;
  let top = 0;
  let scrolls = 0;
  let next = 100;
  Object.defineProperty(scroller, "clientHeight", { configurable: true, get: () => 600 });
  Object.defineProperty(scroller, "scrollHeight", { configurable: true, get: () => (endless ? 600 * (scrolls + 3) : 600 * batches) });
  Object.defineProperty(scroller, "scrollTop", {
    configurable: true,
    get: () => top,
    set: (value: number) => {
      if (value > top) {
        scrolls += 1;
        // The rows that scrolled out of view are no longer drawn.
        for (const card of [...list.children].slice(0, 2)) card.remove();
        const card = template.cloneNode(true) as Element;
        if (newRows) {
          next += 1;
          card.querySelector('[class*="--meta--"] span')!.textContent = `#${next} · Page 2`;
        }
        list.append(card);
      }
      top = value;
    },
  });
  return { scrolls: () => scrolls };
}

describe("list_comments on a panel that draws only part of its rows", () => {
  it("scrolls to the end, counts each thread once, scrolls back, and says it read them all", async () => {
    const page = setUp();
    const scroller = stretch(page.panel, { batches: 4, newRows: true });
    const result = await new Explorer("p", document, window).listComments(PARAMS);
    // 600 px a view, 80% of it a scroll, 2,400 px in all: four scrolls reach the end.
    expect(scroller.scrolls()).toBe(4);
    expect(result.threads.map((thread) => thread.number)).toEqual([31, 30, 29, 28, 101, 102, 103, 104]);
    expect(result.complete).toBe(true);
    expect(page.panel.querySelector<HTMLElement>('[class*="scroller"]')!.scrollTop).toBe(0);
  });

  it("does not count rows drawn again as new threads", async () => {
    const page = setUp();
    stretch(page.panel, { batches: 2, newRows: false });
    const result = await new Explorer("p", document, window).listComments(PARAMS);
    expect(result.threads).toHaveLength(4);
    expect(result.unreadable).toBe(1);
  });

  it("stops once limit is passed and reports complete false", async () => {
    const page = setUp();
    stretch(page.panel, { batches: 6, newRows: true });
    const result = await new Explorer("p", document, window).listComments({ ...PARAMS, limit: 5 });
    expect(result.threads).toHaveLength(5);
    expect(result.leftOut).toBeGreaterThan(0);
    expect(result.complete).toBe(false);
  });

  it("returns what it read with complete false when the UI budget runs out before the end", async () => {
    const page = setUp();
    const scroller = stretch(page.panel, { batches: 0, newRows: true, endless: true });
    const result = await new Explorer("p", document, window).listComments({ ...PARAMS, scope: "page" });
    expect(result.complete).toBe(false);
    expect(result.threads.map((thread) => thread.number)).toEqual([31, 30, 28]);
    expect(result.outOfScope).toBe(scroller.scrolls() + 1);
    expect(result.uiOps).toBeGreaterThanOrEqual(300);
  });
});

describe("the Properties tab goes back to the user's tab", () => {
  it("after inspect_nodes fails, switching once", async () => {
    const page = setUp({ start: "Comments", tool: "Comment" });
    const explorer = new Explorer("p", document, window);
    const { identity } = await explorer.getAnchor();
    // The fixture has no inspection panel, so inspect_nodes fails after switching to Properties.
    await expect(explorer.inspectNodes({ expect: identity, refs: ["1335:5269"] })).rejects.toMatchObject({ code: "UI_NOT_READY" });
    expect(page.clicks).toEqual({ Properties: 1, Comments: 1 });
    expect(selectedTab(page)).toBe("Comments");
  });

  it("after Stop", async () => {
    const page = setUp({ start: "Comments", tool: "Comment" });
    const explorer = new Explorer("p", document, window);
    const { identity } = await explorer.getAnchor();
    page.tab("Properties").addEventListener("click", () => setTimeout(() => explorer.lock.root.querySelector("button")!.click(), 0));
    await expect(explorer.inspectNodes({ expect: identity, refs: ["1335:5269"] })).rejects.toMatchObject({ code: "USER_INTERRUPTED" });
    expect(selectedTab(page)).toBe("Comments");
  });

  it("only once for an operation that asks for the Properties tab several times", async () => {
    const page = setUp({ start: "Comments", tool: "Comment" });
    const explorer = new Explorer("p", document, window);
    await explorer.restoringSidebarTab(async () => {
      await explorer.showPropertiesTab();
      await explorer.showPropertiesTab();
      expect(selectedTab(page)).toBe("Properties");
    });
    expect(page.clicks).toEqual({ Properties: 1, Comments: 1 });
    expect(selectedTab(page)).toBe("Comments");
  });

  it("and stays put when the user was on Properties already", async () => {
    const page = setUp();
    const explorer = new Explorer("p", document, window);
    await explorer.restoringSidebarTab(() => explorer.showPropertiesTab());
    expect(page.clicks).toEqual({});
  });
});
