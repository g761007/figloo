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

interface Behavior {
  start?: string;
  tool?: string;
  /** Figma ties the tool to the tab: Comment brings the Comments tab, other tools the Properties tab, and the Properties tab brings Move. */
  figmaFollows?: boolean;
  /** The Comments tab shows its panel without being marked selected, as M4 suggests on real Figma. */
  commentsTabUnmarked?: boolean;
  /** Clicks on this tab do nothing. */
  deadTab?: string;
}

/**
 * The layers panel fixture with the comments fixture added, made to behave like Figma: the Comments
 * tab shows the panel and switches the tool to Comment; the Properties tab hides the panel; a toolbar
 * button presses that tool. `figmaFollows` and the other options vary the parts not seen on real Figma.
 */
function setUp({ start = "Properties", tool = "Move", figmaFollows = false, commentsTabUnmarked = false, deadTab }: Behavior = {}): Page {
  document.documentElement.innerHTML = new DOMParser().parseFromString(LAYERS, "text/html").documentElement.innerHTML;
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(FILE_URL);
  for (const child of [...new DOMParser().parseFromString(COMMENTS, "text/html").body.children]) document.body.append(document.importNode(child, true));
  const sidebar = document.querySelector('[aria-label="Right sidebar"]')!;
  const panel = sidebar.querySelector('[aria-label="Comments panel"]')!;
  const tools = [...document.querySelectorAll('[role="toolbar"] button')];
  const press = (name: string) => tools.forEach((el) => el.setAttribute("aria-pressed", String(el.getAttribute("aria-label")!.startsWith(name))));
  const tab = (name: string) => [...sidebar.querySelectorAll<HTMLElement>('[role="tab"]')].find((el) => el.textContent === name)!;
  const select = (name: string) => {
    for (const el of sidebar.querySelectorAll('[role="tab"]')) el.setAttribute("aria-selected", String(el.textContent === name && !(name === "Comments" && commentsTabUnmarked)));
    if (name === "Comments") sidebar.append(panel);
    else panel.remove();
  };
  const clicks: Record<string, number> = {};
  const count = (name: string) => (clicks[name] = (clicks[name] ?? 0) + 1);
  tab("Comments").addEventListener("click", () => {
    count("Comments");
    if (deadTab === "Comments") return;
    select("Comments");
    press("Comment");
  });
  tab("Properties").addEventListener("click", () => {
    count("Properties");
    if (deadTab === "Properties") return;
    select("Properties");
    if (figmaFollows) press("Move");
  });
  for (const el of tools) {
    el.addEventListener("click", () => {
      const name = el.getAttribute("aria-label")!.split(" (")[0]!;
      count(name);
      press(el.getAttribute("aria-label")!);
      if (figmaFollows) select(name === "Comment" ? "Comments" : "Properties");
    });
  }
  // Esc in Comment mode goes back to Move and the Properties tab, as snapshot_layer met it on real Figma (M4).
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && tools.some((el) => el.getAttribute("aria-label")!.startsWith("Comment") && el.getAttribute("aria-pressed") === "true")) {
      press("Move");
      select("Properties");
    }
  });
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
    /\b\d+ (reply|replies|images?)\b/g,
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
      { number: 27, page: "Page 1", author: "Tester B", time: "4 days ago", text: "Sample feedback 27", replies: 2, unread: false },
      { number: 26, page: "Page 2", author: "Tester A", time: "5 days ago", text: "Sample feedback 26", replies: 1, unread: false },
      expect.objectContaining({ number: 25, author: "Tester C" }),
    ]);
    // The whole text, though the panel cuts it to three lines on screen.
    expect(result.threads[3]!.text).toMatch(/to the end 4$/);
    expect(result).toMatchObject({ unreadable: 1, leftOut: 0, outOfScope: 0, complete: true, resolvedIncluded: "unknown", toolbarUnread: 2 });
    expect(result.identity.page).toBe("Page 1");
  });

  it("leaves the footer's replies and images out of the text, by its class or else by its words", async () => {
    const result = await new Explorer("p", document, window).listComments(PARAMS);
    const texts = result.threads.map((thread) => thread.text).join("\n");
    expect(texts).not.toMatch(/repl|image/);
  });

  it("leaves a footer drawn in the text's own block out too, but keeps such words inside the text", async () => {
    const body = page.panel.querySelectorAll('[class*="--body--"]')[0]!;
    body.innerHTML = "<p>Sample feedback 1<br>2 images in Sample feedback 2<br>3 replies · 2 images</p>";
    const result = await new Explorer("p", document, window).listComments(PARAMS);
    expect(result.threads[0]!.text).toBe("Sample feedback 1\n2 images in Sample feedback 2");
  });

  it("keeps the numbers of a numbered list, and the spaces between words in separate inline elements", async () => {
    // M4 retest on real Figma: a numbered list came back as bullets, and two texts each lost a space.
    const result = await new Explorer("p", document, window).listComments(PARAMS);
    expect(result.threads.find((thread) => thread.number === 25)!.text).toBe("Sample feedback 25 Sample link\nSample first Sample second\n1. Sample step 1\n2. Sample step 2");
  });

  it("numbers a list from its start, and does not number an item twice", async () => {
    const body = page.panel.querySelectorAll('[class*="--body--"]')[0]!;
    body.innerHTML = '<ol start="3"><li>Sample step 3</li><li>4. Sample step 4</li></ol>';
    const result = await new Explorer("p", document, window).listComments(PARAMS);
    expect(result.threads[0]!.text).toBe("3. Sample step 3\n4. Sample step 4");
  });

  it("keeps the shown page's threads for scope page, and counts the others", async () => {
    const result = await new Explorer("p", document, window).listComments({ ...PARAMS, scope: "page" });
    expect(result.threads.map((thread) => thread.number)).toEqual([31, 30, 28, 27]);
    expect(result.outOfScope).toBe(3);
  });

  it("returns at most limit threads and says how many it left out", async () => {
    const result = await new Explorer("p", document, window).listComments({ ...PARAMS, scope: "page", limit: 2 });
    expect(result.threads.map((thread) => thread.number)).toEqual([31, 30]);
    expect(result.leftOut).toBe(2);
  });

  it("names no author with authors false, giving placeholders that stay the same within the call", async () => {
    const result = await new Explorer("p", document, window).listComments({ ...PARAMS, authors: false });
    expect(result.threads.map((thread) => thread.author)).toEqual(["Author 1", "Author 2", "Author 1", "Author 3", "Author 2", "Author 1", "Author 3"]);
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
  it("clicks the tool the user had and then their tab, and reports both back", async () => {
    const page = setUp({ tool: "Hand tool" });
    const result = await new Explorer("p", document, window).listComments(PARAMS);
    expect(selectedTab(page)).toBe("Properties");
    expect(page.pressed()).toEqual(["Hand tool"]);
    expect(page.clicks).toEqual({ Comments: 1, "Hand tool": 1, Properties: 1 });
    expect(result.restored).toEqual({ tab: true, tool: true, view: true, selection: true });
    expect(page.panel.isConnected).toBe(false);
  });

  it("lets Figma bring the Properties tab back with Move, clicking no tab", async () => {
    const page = setUp({ figmaFollows: true });
    const result = await new Explorer("p", document, window).listComments(PARAMS);
    expect(page.pressed()).toEqual(["Move"]);
    expect(page.clicks).toEqual({ Comments: 1, Move: 1 });
    expect(result.restored).toMatchObject({ tab: true, tool: true });
  });

  it("reports the tab back from where the sidebar ends, also when Figma does not mark the Comments tab selected", async () => {
    // M4 on real Figma: four calls ended on Properties yet reported tab false.
    const page = setUp({ commentsTabUnmarked: true });
    const result = await new Explorer("p", document, window).listComments(PARAMS);
    expect(result.threads).toHaveLength(7);
    expect(selectedTab(page)).toBe("Properties");
    expect(result.restored.tab).toBe(true);
  });

  it("reports the tab not back when the click on the user's tab does nothing", async () => {
    setUp({ deadTab: "Properties" });
    const result = await new Explorer("p", document, window).listComments(PARAMS);
    expect(result.restored).toMatchObject({ tab: false, tool: true });
  });

  it("switches nothing when the Comments tab is already open, and leaves Comment mode on", async () => {
    const page = setUp({ start: "Comments", tool: "Comment" });
    const result = await new Explorer("p", document, window).listComments(PARAMS);
    expect(result.threads).toHaveLength(7);
    expect(page.clicks).toEqual({});
    expect(selectedTab(page)).toBe("Comments");
    expect(page.pressed()).toEqual(["Comment (2 unread)"]);
    expect(result.restored).toMatchObject({ tab: true, tool: true });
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
    expect(result.threads.map((thread) => thread.number)).toEqual([31, 30, 29, 28, 27, 26, 25, 101, 102, 103, 104]);
    expect(result.complete).toBe(true);
    expect(page.panel.querySelector<HTMLElement>('[class*="scroller"]')!.scrollTop).toBe(0);
  });

  it("does not count rows drawn again as new threads", async () => {
    const page = setUp();
    stretch(page.panel, { batches: 2, newRows: false });
    const result = await new Explorer("p", document, window).listComments(PARAMS);
    expect(result.threads).toHaveLength(7);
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
    expect(result.threads.map((thread) => thread.number)).toEqual([31, 30, 28, 27]);
    expect(result.outOfScope).toBe(scroller.scrolls() + 3);
    expect(result.uiOps).toBeGreaterThanOrEqual(300);
  });
});

describe("operations that read Properties put back the user's tab and tool", () => {
  it("after inspect_nodes fails: Comment mode left first, and Comment mode and the Comments tab back after", async () => {
    const page = setUp({ start: "Comments", tool: "Comment" });
    const explorer = new Explorer("p", document, window);
    const { identity } = await explorer.getAnchor();
    // The fixture has no inspection panel, so inspect_nodes fails after switching to Properties.
    await expect(explorer.inspectNodes({ expect: identity, refs: ["1335:5269"] })).rejects.toMatchObject({ code: "UI_NOT_READY" });
    expect(page.clicks).toEqual({ Move: 1, Properties: 1, Comment: 1, Comments: 1 });
    expect(selectedTab(page)).toBe("Comments");
    expect(page.pressed()).toEqual(["Comment (2 unread)"]);
  });

  it("after Stop", async () => {
    const page = setUp({ start: "Comments", tool: "Comment" });
    const explorer = new Explorer("p", document, window);
    const { identity } = await explorer.getAnchor();
    page.tab("Properties").addEventListener("click", () => setTimeout(() => explorer.lock.root.querySelector("button")!.click(), 0));
    await expect(explorer.inspectNodes({ expect: identity, refs: ["1335:5269"] })).rejects.toMatchObject({ code: "USER_INTERRUPTED" });
    expect(selectedTab(page)).toBe("Comments");
    expect(page.pressed()).toEqual(["Comment (2 unread)"]);
  });

  it("only once for an operation that asks for the Properties tab several times", async () => {
    const page = setUp({ start: "Comments", tool: "Comment" });
    const explorer = new Explorer("p", document, window);
    await explorer.keepingUi(async () => {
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
    await explorer.keepingUi(() => explorer.showPropertiesTab(), true);
    expect(page.clicks).toEqual({});
  });

  it("at the end of a tool call of several steps, as snapshot_layer's under the service worker's lock, not after each step", async () => {
    // M4 on real Figma: snapshot_layer started in Comment mode ended on Properties with Move, as Esc during its capture leaves them.
    const page = setUp({ start: "Comments", tool: "Comment", figmaFollows: true });
    const explorer = new Explorer("p", document, window);
    explorer.beginUi(30_000);
    await explorer.keepingUi(async () => {
      // Comment mode is left before the step reads the view or selects layers.
      expect(page.pressed()).toEqual(["Move"]);
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    }, true);
    await explorer.keepingUi(() => explorer.showPropertiesTab(), true);
    expect(selectedTab(page)).toBe("Properties");
    expect(await explorer.endUi()).toEqual({ tab: true, tool: true });
    expect(selectedTab(page)).toBe("Comments");
    expect(page.pressed()).toEqual(["Comment (2 unread)"]);
  });

  it("even when an earlier span never ended and its lease ran out", async () => {
    const page = setUp({ start: "Comments", tool: "Comment" });
    const explorer = new Explorer("p", document, window);
    explorer.beginUi(0);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await explorer.keepingUi(() => explorer.showPropertiesTab());
    expect(selectedTab(page)).toBe("Comments");
  });
});
