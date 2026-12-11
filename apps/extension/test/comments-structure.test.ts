// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The structure dump the owner pastes into the Console of a real Figma file (tests/canary/comments-structure.js).
 * Its output may be shared and committed, so it must never carry what people wrote: the page below plants
 * sentinel strings wherever Figma puts comment text, names, avatars, IDs, and page names.
 */
const SOURCE = readFileSync(resolve(import.meta.dirname, "../../../tests/canary/comments-structure.js"), "utf8");

const SENTINELS = ["SENTINEL", "sentinel", "9876543210", "1234567890", "avatar.example", "http"];

const tight = (html: string) => html.trim().replace(/>\s+</g, "><");

/** The comments UI as probed on 2026-12-10, reduced, with sentinels in place of anything people wrote. */
function page() {
  document.head.innerHTML = "";
  // Figma's markup has no whitespace between elements.
  document.body.innerHTML = tight(`
    <div role="toolbar" aria-label="Editor"><button aria-label="Comment (13 unread)" aria-pressed="true"></button></div>
    <div role="region" aria-label="Right sidebar">
      <div role="tablist"><button role="tab" aria-selected="true">Comments</button><button role="tab" aria-selected="false">Properties</button></div>
      <div aria-label="Comments panel" class="comments_panel--root--Ab3xY">
        <input aria-label="Search for comments" placeholder="SENTINEL-PLACEHOLDER" value="SENTINEL-QUERY">
        <div class="comments_panel--scroller--Qw12e" style="overflow-y: auto; height: 100px">
          <div style="position: relative; height: 400px">
            <div class="comments_row_presentation--cardRoot--Zx9cV SENTINEL-CLASS" style="position: absolute; top: 0px; background-image: url(https://avatar.example/SENTINEL-BG.png)">
              <button data-card-main-action="true" aria-label="Select comment by SENTINEL-AUTHOR, SENTINEL-TEXT first, Unread comment thread, 3 replies"></button>
              <img src="https://avatar.example/SENTINEL-AVATAR.png" alt="SENTINEL-AUTHOR" title="SENTINEL-TITLE">
              <span>#29 · SENTINEL-PAGE</span><span>SENTINEL-AUTHOR</span><span></span><span>2 days ago</span>
              <div>SENTINEL-TEXT body</div><ul><li>SENTINEL-ITEM</li></ul><span>3 replies</span>
            </div>
            <div class="comments_row_presentation--cardRoot--Zx9cV" style="position: absolute; top: 120px" data-comment-id="1234567890" data-testid="SENTINEL-TESTID">
              <button data-card-main-action="true" aria-label="Select comment by SENTINEL-OTHER, SENTINEL-SHORT, 1 reply"></button>
              <span>#27 · SENTINEL-PAGE</span><span>SENTINEL-OTHER</span><span>1 week ago</span><span>SENTINEL-SHORT</span><span>1 reply</span>
            </div>
            <div class="comments_row_presentation--cardRoot--Zx9cV" style="position: absolute; top: 240px">
              <button data-card-main-action="true" aria-label="SENTINEL-UNKNOWN label, 0 replies"></button>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div class="comments_view--outerAnchorContainer--rIEo2"></div>
    <div aria-label="Comments on canvas"><button aria-label="Create new comment"></button></div>
    <clustered-pins data-fullscreen-intercept=""></clustered-pins>`);
  const shadow = document.querySelector("clustered-pins")!.attachShadow({ mode: "open" });
  shadow.innerHTML = tight(`
    <style>.pin { opacity: 1 }</style>
    <div class="overlay" data-testid="clustered-comments-wrapper" aria-hidden="true">
      <figma-pinnable-comment-pin id="9876543210" style="transform: translate3d(12px, 34px, 0px); background: url(https://avatar.example/SENTINEL-PIN.png)">
        <div data-testid="pinnable-comment-pin" role="button" aria-label="Comment by SENTINEL-AUTHOR, SENTINEL-TEXT">
          <img src="https://avatar.example/SENTINEL-PIN-AVATAR.png" alt="SENTINEL-AUTHOR">
          <div>SENTINEL-TITLE</div><div>SENTINEL-TEXT preview</div><div>3 replies</div>
        </div>
      </figma-pinnable-comment-pin>
      <figma-pinnable-comment-pin id="1234567890" style="transform: translate3d(50px, 60px, 0px)"></figma-pinnable-comment-pin>
    </div>`);
}

/** Runs the file the way the Console does and returns what it printed. */
function run(): { printed: string; result: unknown } {
  const printed: string[] = [];
  const fakeConsole = { log: (...args: unknown[]) => printed.push(args.map(String).join(" ")) };
  const result = new Function("console", `return eval(${JSON.stringify(SOURCE)})`)(fakeConsole);
  return { printed: printed.join("\n"), result };
}

describe("the comments structure dump", () => {
  it("prints no comment text, names, avatars, IDs, page names, or URLs, wherever Figma puts them", () => {
    page();
    const { printed, result } = run();
    for (const sentinel of SENTINELS) expect(printed).not.toContain(sentinel);
    expect(String(result)).not.toMatch(/SENTINEL/);
  });

  it("still counts what list_comments and the pin fix need: rows, unread, replies, pins, and the toolbar's count", () => {
    page();
    const { printed } = run();
    const dump = JSON.parse(printed);
    expect(dump.counts).toMatchObject({
      toolbarUnread: 13,
      commentsPanelOpen: true,
      rows: 3,
      unreadRows: 1,
      rowsWithReplies: 2,
      rowsWithoutKnownLabel: 1,
      listElements: 2,
      pinHosts: 1,
      pinHostsWithOpenShadow: 1,
      pins: 2,
      pinsOutsideShadow: 0,
      oldPinContainers: 1,
      oldPinContainerChildren: [0],
    });
    expect(dump.counts.repliesForms.sort()).toEqual(["replies", "reply"]);
    expect(dump.counts.sidebarTabs).toEqual([
      { text: "Comments", selected: true },
      { text: "Properties", selected: false },
    ]);
    expect(dump.rows[0].label).toEqual({ pattern: "Select comment by …", replies: 3, repliesForm: "replies", unread: true, parts: [15, 19] });
    expect(dump.rows[0].texts).toEqual(["<#n · page:13>", "<text:15>", "<time>", "<text:18>", "<text:13>", "<replies:3 replies>"]);
  });

  it("leaves the whole panel tree out by default, giving the first two cards and the elements above them instead", () => {
    page();
    const small = run().printed;
    const dump = JSON.parse(small);
    expect(dump).toMatchObject({ fullPanel: false, panel: null });
    expect(dump.cards).toHaveLength(2);
    expect(dump.cards[0].class).toBe("comments_row_presentation--cardRoot--Zx9cV <len:14>");
    expect(dump.panelToFirstCard.map((el: { class?: string; tag: string }) => el.class ?? el.tag)).toEqual(["comments_panel--scroller--Qw12e", "div"]);
    for (const sentinel of SENTINELS) expect(small).not.toContain(sentinel);
    (window as unknown as { figlooDumpPanel?: boolean }).figlooDumpPanel = true;
    try {
      expect(small.length).toBeLessThan(run().printed.length);
    } finally {
      delete (window as unknown as { figlooDumpPanel?: boolean }).figlooDumpPanel;
    }
  });

  it("keeps the structure a fixture copies: classes, fixed attribute values, positions, and the shadow root", () => {
    page();
    (window as unknown as { figlooDumpPanel?: boolean }).figlooDumpPanel = true;
    const dump = JSON.parse(run().printed);
    delete (window as unknown as { figlooDumpPanel?: boolean }).figlooDumpPanel;
    expect(dump.fullPanel).toBe(true);
    const card = dump.panel.children[1].children[0].children[0];
    expect(card.class).toBe("comments_row_presentation--cardRoot--Zx9cV <len:14>");
    expect(card.attrs.style).toEqual({ position: "absolute", top: "0px", "background-image": expect.stringMatching(/^<len:\d+>$/) });
    expect(card.children[0].attrs["data-card-main-action"]).toBe("true");
    const host = dump.pins[0];
    expect(host.attrs).toEqual({ "data-fullscreen-intercept": "" });
    const wrapper = host.shadow.children[1];
    expect(wrapper.attrs).toEqual({ "data-testid": "clustered-comments-wrapper", "aria-hidden": "true" });
    const pin = wrapper.children[0];
    expect(pin.attrs.id).toBe("<len:10>");
    expect(pin.attrs.style.transform).toBe("translate3d(12px, 34px, 0px)");
    expect(pin.children[0].attrs).toMatchObject({ "data-testid": "pinnable-comment-pin", role: "button", "aria-label": { pattern: "Comment by …", parts: [15, 13] } });
  });
});
