// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { DomRowSource } from "../src/adapter/dom-source.js";
import { ExplorerCore, mirrorState } from "../src/adapter/explorer-core.js";
import { commentMode, leaveCommentMode, pressedTool, readUiState, restoreUiState } from "../src/adapter/ui-state.js";

interface Figma {
  /** Clicks each button got, by "shown" or "hidden" and its tool. */
  clicks: Record<string, number>;
  mirror: () => boolean;
  selectedTab: () => string | null;
}

/**
 * The toolbar and sidebar as found on real Figma on 2026-12-11: one Editor toolbar holding rows of
 * hidden copies of the tool buttons (aria-hidden, invisible) before and after the row on screen; the
 * copies show the same aria-pressed, and a click on one does nothing. A click on a button on screen
 * switches the tool; Comment brings the Comments tab and removes the screen reader mirror, Move brings
 * the Properties tab and, after `mirrorDelayMs`, the mirror. `moveWorks: false` and `mirrorDelayMs: null`
 * model a Move that does nothing and a mirror that never comes back.
 */
function figma({ tool = "Comment", moveWorks = true, mirrorDelayMs = 100 as number | null } = {}): Figma {
  const row = (hidden: boolean) =>
    `<div${hidden ? ' aria-hidden="true" style="visibility: hidden"' : ""}>` +
    ["Move", "Hand tool", "Comment (2 unread)"].map((label) => `<button aria-label="${label}" aria-pressed="false"${hidden ? ' aria-hidden="true"' : ""}></button>`).join("") +
    "</div>";
  document.body.innerHTML = `
    <div role="toolbar" aria-label="Editor">${row(true)}${row(false)}${row(true)}</div>
    <div role="region" aria-label="Right sidebar"><div role="tablist">
      <button role="tab" aria-selected="false">Comments</button><button role="tab" aria-selected="false">Properties</button>
    </div></div>`;
  const clicks: Record<string, number> = {};
  const buttons = [...document.querySelectorAll<HTMLElement>("button[aria-pressed]")];
  const name = (el: Element) => el.getAttribute("aria-label")!.split(" (")[0]!;
  const tabs = [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
  const selectTab = (label: string) => tabs.forEach((tab) => tab.setAttribute("aria-selected", String(tab.textContent === label)));
  const setMirror = (on: boolean) => {
    document.getElementById("hidden-input-activedescendant")?.remove();
    if (on) document.body.insertAdjacentHTML("beforeend", '<div id="hidden-input-activedescendant" role="main"><div style="left: 10px; top: 20px; width: 500px"><div data-nodeid="1:2"></div></div></div>');
  };
  const press = (tool: string) => {
    for (const button of buttons) button.setAttribute("aria-pressed", String(name(button) === tool));
    selectTab(tool === "Comment" ? "Comments" : "Properties");
    if (tool === "Comment") setMirror(false);
    else if (mirrorDelayMs !== null) setTimeout(() => setMirror(true), mirrorDelayMs);
  };
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const key = `${button.getAttribute("aria-hidden") === "true" ? "hidden" : "shown"} ${name(button)}`;
      clicks[key] = (clicks[key] ?? 0) + 1;
      if (button.getAttribute("aria-hidden") === "true" || (name(button) === "Move" && !moveWorks)) return;
      press(name(button));
    });
  }
  for (const button of buttons) button.setAttribute("aria-pressed", String(name(button) === tool));
  selectTab(tool === "Comment" ? "Comments" : "Properties");
  setMirror(tool !== "Comment");
  return { clicks, mirror: () => document.getElementById("hidden-input-activedescendant") !== null, selectedTab: () => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent ?? null };
}

describe("leaving Comment mode on Figma's toolbar with hidden copies of its buttons", () => {
  it("clicks the Move button on screen, not the hidden copy before it, and waits for the mirror to come back", async () => {
    const page = figma();
    expect(commentMode(document)).toBe(true);
    expect(page.mirror()).toBe(false);
    expect(await leaveCommentMode(document)).toBe("left");
    expect(page.clicks).toEqual({ "shown Move": 1 });
    expect(pressedTool(document)).toBe("Move");
    expect(page.mirror()).toBe(true);
    expect(new DomRowSource(document).canvasView()).toEqual({ x: 10, y: 20, zoom: 0.5 });
  });

  it("does nothing outside Comment mode", async () => {
    const page = figma({ tool: "Move" });
    expect(await leaveCommentMode(document)).toBeNull();
    expect(page.clicks).toEqual({});
  });

  it("says so when the mirror does not come back, and the view's note says it too", async () => {
    figma({ mirrorDelayMs: null });
    const core = new ExplorerCore("p", document, window);
    await core.keepingUi(async () => {
      expect(core.leftCommentMode).toBe("no mirror");
      expect(mirrorState(core, new DomRowSource(document))).toMatch(/^there is no screen reader mirror, not even 2 s after leaving Comment mode \(.*tool Move/);
    }, true);
  });

  it("says so when the click on Move does not leave Comment mode", async () => {
    figma({ moveWorks: false });
    const core = new ExplorerCore("p", document, window);
    await core.keepingUi(async () => {
      expect(core.leftCommentMode).toBe("stuck");
      expect(mirrorState(core, new DomRowSource(document))).toMatch(/did not leave Comment mode \(.*tool Comment/);
    }, true);
  });

  it("puts the user back in Comment mode and on the Comments tab at the end, by the Comment button on screen", async () => {
    const page = figma();
    const before = readUiState(document);
    expect(before).toEqual({ tab: "Comments", tool: "Comment" });
    await leaveCommentMode(document);
    expect(page.selectedTab()).toBe("Properties");
    expect(await restoreUiState(document, before)).toEqual({ tab: true, tool: true });
    expect(page.clicks).toEqual({ "shown Move": 1, "shown Comment": 1 });
    expect(commentMode(document)).toBe(true);
    expect(page.selectedTab()).toBe("Comments");
  });

  it("starts each span afresh, so a note does not carry over from an earlier tool call", async () => {
    figma({ mirrorDelayMs: null });
    const core = new ExplorerCore("p", document, window);
    await core.keepingUi(async () => undefined, true);
    expect(core.leftCommentMode).toBe("no mirror");
    figma({ tool: "Move" });
    await core.keepingUi(async () => expect(core.leftCommentMode).toBeNull(), true);
  });
});
