import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import "../../index.css";
import ChatMarkdown from "../ChatMarkdown";

const json = '{\n  "one": {\n    "bracket": "[literal]",\n    "values": [\n      1,\n      2\n    ]\n  },\n  "two": {\n    "values": [\n      3\n    ]\n  }\n}';

it("folds inline, preserves the closing punctuation, and copies the original source", async () => {
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text={"```json\n" + json + "\n```"} />,
    { router: false },
  );
  const fold = screen.getByRole("button", { name: "Fold { on line 2" });
  await fold.click();
  await expect.element(screen.getByRole("button", { name: "Expand { on line 2" })).toBeVisible();
  const block = document.querySelector(".bracket-guide-block")!;
  const row = [...block.querySelectorAll("[data-bracket-row]")].find(node => node.textContent?.includes('"one"'))!;
  expect(row.textContent?.trim()).toBe('"one": {…},');
  expect(block.textContent).not.toContain("[literal]");
  expect(block.textContent).toContain('"two"');
  using clipboard = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  await screen.getByRole("button", { name: "Copy code" }).click();
  await vi.waitFor(() => expect(clipboard).toHaveBeenCalledWith(json));
  await screen.getByRole("button", { name: "Expand { on line 2" }).click();
  expect(block.textContent).toContain("[literal]");
  expect(block.querySelectorAll(".bracket-fold")).toHaveLength(5);
});

it("uses the indent band under the pointer on the same line", async () => {
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text={"```json\n" + json + "\n```"} />,
    { router: false },
  );
  const fold = screen.getByRole("button", { name: "Fold { on line 2" });
  await expect.element(fold).toBeVisible();
  const root = document.querySelector<HTMLElement>(".bracket-source")!;
  const rows = root.querySelectorAll("[data-bracket-row]");
  const row = rows[4]!.getBoundingClientRect();
  const rect = root.getBoundingClientRect();
  const y = (row.top + row.bottom) / 2;
  const bands = Array.from(root.querySelectorAll(".bracket-layer rect")).filter(item => {
    const min = Number(item.getAttribute("y")) + rect.top;
    return min <= y && y < min + Number(item.getAttribute("height"));
  });
  expect(bands.length).toBeGreaterThanOrEqual(3);
  const active = new Set<string>();
  for (const band of bands) {
    const x = rect.left + Number(band.getAttribute("x")) + Number(band.getAttribute("width")) / 2;
    rows[4]!.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: x, clientY: y }));
    const connected = root.querySelector(".bracket-connected");
    if (connected) active.add(connected.getAttribute("data-bracket-guide")!);
  }
  expect(active.size).toBeGreaterThanOrEqual(3);
  root.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
  expect(root.querySelector(".bracket-connected")).toBeNull();
});

it("keeps the fold carets to the left of the source at every indentation", async () => {
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text={"```json\n" + json + "\n```"} />,
    { router: false },
  );
  await expect.element(screen.getByRole("button", { name: "Fold { on line 2" })).toBeVisible();

  for (const caret of document.querySelectorAll<HTMLButtonElement>(".bracket-fold")) {
    const source = caret.parentElement!.querySelector("[data-bracket-text]")!;
    const walker = document.createTreeWalker(source, NodeFilter.SHOW_TEXT);
    let token = walker.nextNode();
    while (token && !/\S/.test(token.textContent ?? "")) token = walker.nextNode();
    expect(token).not.toBeNull();

    const offset = token!.textContent!.search(/\S/);
    const character = document.createRange();
    character.setStart(token!, offset);
    character.setEnd(token!, offset + 1);
    expect(caret.getBoundingClientRect().right).toBeLessThan(character.getBoundingClientRect().left);
  }
});

it("joins the native bracket glyphs and remeasures them after a font change", async () => {
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text={"```json\n" + json + "\n```"} />,
    { router: false },
  );
  await expect.element(screen.getByRole("button", { name: "Fold [ on line 4" })).toBeVisible();

  const root = document.querySelector<HTMLElement>(".bracket-source")!;
  const button = root.querySelector<HTMLButtonElement>('[aria-label="Fold [ on line 4"]')!;
  const id = button.dataset.pair;
  const open = root.querySelector<HTMLElement>(`[data-pair="${id}"][data-bracket-glyph="open"]`)!;
  const close = root.querySelector<HTMLElement>(`[data-pair="${id}"][data-bracket-glyph="close"]`)!;
  const overlay = root.querySelector(".bracket-lines")!;
  const guide = () => overlay.querySelector<SVGPathElement>(".bracket-connected")!;
  const appearance = document.documentElement.style;
  const previousFamily = appearance.getPropertyValue("--font-mono");
  const previousSize = appearance.getPropertyValue("--font-size-code");

  function checkJoins() {
    const line = guide();
    const bounds = overlay.getBoundingClientRect();
    for (const [glyph, point] of [[open, line.getPointAtLength(0)], [close, line.getPointAtLength(line.getTotalLength())]] as const) {
      const rect = glyph.getBoundingClientRect();
      const baseline = glyph.lastElementChild!.getBoundingClientRect().top;
      expect(getComputedStyle(glyph).color).toBe(getComputedStyle(glyph.parentElement!).color);
      expect(bounds.left + point.x).toBeGreaterThanOrEqual(rect.left - 0.5);
      expect(bounds.left + point.x).toBeLessThan(rect.right);
      expect(bounds.top + point.y).toBeGreaterThan(baseline);
      expect(bounds.top + point.y).toBeLessThan(rect.bottom + 0.5);
    }
  }

  try {
    button.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
    checkJoins();
    appearance.setProperty("--font-mono", '"Courier New", monospace');
    await vi.waitFor(() => {
      expect(getComputedStyle(open).fontFamily).toContain("Courier New");
      checkJoins();
    });

    const initial = guide().getAttribute("d");
    appearance.setProperty("--font-size-code", "25px");
    await vi.waitFor(() => {
      expect(guide().getAttribute("d")).not.toBe(initial);
      checkJoins();
    });
  } finally {
    appearance.setProperty("--font-mono", previousFamily);
    appearance.setProperty("--font-size-code", previousSize);
  }
});

it("gives the folded placeholder more room on hover, then returns to its resting width", async () => {
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text={"```json\n" + json + "\n```"} />,
    { router: false },
  );
  await screen.getByRole("button", { name: "Fold [ on line 4" }).click();
  await expect.element(screen.getByRole("button", { name: "Expand [ on line 4" })).toBeVisible();
  const root = document.querySelector(".bracket-source")!;
  const placeholder = root.querySelector<HTMLElement>(".bracket-fold-placeholder")!;
  const end = root.querySelector<HTMLElement>(`[data-bracket-glyph="close"][data-pair="${placeholder.dataset.pair}"]`)!;
  const leftEdge = () => end.getBoundingClientRect().left;
  const exit = () => root.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));

  exit();
  await vi.waitFor(() => expect(parseFloat(getComputedStyle(placeholder).paddingLeft)).toBeLessThan(2));
  const rest = leftEdge();
  placeholder.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
  await vi.waitFor(() => expect(leftEdge()).toBeGreaterThan(rest + 3));
  exit();
  await vi.waitFor(() => expect(leftEdge()).toBeLessThan(rest + 0.5));
});

it("animates the real rows and moves the following lines in both directions", async () => {
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text={"```json\n" + json + "\n```"} />,
    { router: false },
  );
  const opening = screen.getByRole("button", { name: "Fold [ on line 4" });
  const closing = screen.getByRole("button", { name: "Expand [ on line 4" });
  await expect.element(opening).toBeVisible();
  const root = document.querySelector(".bracket-source")!;
  const next = [...root.querySelectorAll<HTMLElement>("[data-bracket-row]")].find(row => row.textContent?.includes('"two"'))!;
  const nextY = () => next.getBoundingClientRect().top;
  const expandedY = nextY();

  await opening.click();
  await vi.waitFor(() => {
    const moving = root.querySelector<HTMLElement>("[data-fold-row-motion]");
    expect(moving?.inert).toBe(true);
    expect(moving?.getAnimations()).toHaveLength(1);
    expect(nextY()).toBeLessThan(expandedY);
  });
  await expect.element(closing).toBeVisible();
  const collapsedY = nextY();

  await closing.click();
  await vi.waitFor(() => {
    const moving = root.querySelector<HTMLElement>("[data-fold-row-motion]");
    expect(moving?.inert).toBe(false);
    expect(moving?.getAnimations()).toHaveLength(1);
    expect(nextY()).toBeGreaterThan(collapsedY);
  });
  await vi.waitFor(() => expect(root.querySelector("[data-fold-row-motion]")).toBeNull());
  expect(nextY()).toBeCloseTo(expandedY);

  using reduceMotion = vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
  await opening.click();
  await expect.element(closing).toBeVisible();
  expect(reduceMotion).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
  expect(root.querySelector("[data-fold-row-motion]")).toBeNull();
});
