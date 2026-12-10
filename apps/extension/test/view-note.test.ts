// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { DomRowSource } from "../src/adapter/dom-source.js";
import { ExplorerCore, mirrorState } from "../src/adapter/explorer-core.js";
import { watchForUser } from "../src/adapter/operation.js";

/**
 * viewNote says why Figloo could not put the user's view back. It exists to find out why Comment mode
 * lost the view on real Figma (M4 retest, 2026-12-10), so it must tell the cases apart: no mirror, a
 * mirror that places no layer, and a mirror that shows a view, with the zoom label, tool, and selection.
 */
function page(mirror: string) {
  document.body.innerHTML = `
    <button aria-label="93%, zoom and view options"></button>
    <div role="toolbar"><button aria-label="Move" aria-pressed="true"></button><button aria-label="Comment (2 unread)" aria-pressed="false"></button></div>
    <input class="focus-target" aria-label="Figma Design, nothing selected">
    ${mirror}`;
}

describe("viewNote", () => {
  beforeEach(() => page(""));

  it("tells no mirror, a mirror placing no layer, and a mirror showing a view apart, with what else the page showed", () => {
    const core = new ExplorerCore("p", document, window);
    const state = () => mirrorState(core, new DomRowSource(document));
    expect(state()).toBe("there is no screen reader mirror (zoom label 93%, tool Move, 0 selected)");
    page('<div id="hidden-input-activedescendant" role="main"><div></div></div>');
    expect(state()).toBe("the screen reader mirror places no layer: 1 boxes, 0 layers (zoom label 93%, tool Move, 0 selected)");
    page('<div id="hidden-input-activedescendant" role="main"><div style="left: 12px; top: -40px; width: 930px"><div data-nodeid="1:2"></div></div></div>');
    expect(state()).toBe("the screen reader mirror shows zoom 0.93, origin 12,-40 (zoom label 93%, tool Move, 0 selected)");
  });

  it("says why putViewBack gave up, and clears the note once it did not", async () => {
    const core = new ExplorerCore("p", document, window);
    const user = watchForUser(window);
    expect(await core.putViewBack(null, user)).toBe(false);
    expect(core.viewNote).toBe("Figloo had no view of the user's to put back");
    core.running = true;
    expect(await core.putViewBack({ x: 0, y: 0, zoom: 1 }, user)).toBe(false);
    expect(core.viewNote).toBe("another Figloo operation was running");
    user.dispose();
  });
});
