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
  const block = document.querySelector(".scopefold-code-block")!;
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
    if (connected) active.add(connected.getAttribute("data-scopefold-guide")!);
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

it("copies hidden source within the exact selection and keeps a text drag from opening the fold", async () => {
  const code = '{\n    "slots": [\n        {\n            "items": [\n                [10, 20],\n                ["Spare"]\n            ],\n            "note": "Keep [brackets] inside strings"\n        }\n    ]\n}';
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text={"```json\n" + code + "\n```"} />,
    { router: false },
  );
  await screen.getByRole("button", { name: "Fold { on line 3" }).click();
  const placeholder = screen.getByRole("button", { name: "Expand folded code" });
  await expect.element(placeholder).toBeVisible();
  const root = document.querySelector(".bracket-source")!;
  const open = root.querySelector<HTMLElement>('[data-fold-expand] [data-bracket-glyph="open"]')!;
  const close = root.querySelector<HTMLElement>('[data-fold-expand] [data-bracket-glyph="close"]')!;
  const selection = document.getSelection()!;
  const range = document.createRange();
  range.setStart(open.firstChild!, 0);
  range.setEnd(close.firstChild!, 1);
  selection.removeAllRanges();
  selection.addRange(range);

  try {
    expect(selection.toString()).toBe("{…}");
    root.querySelector<HTMLElement>(".bracket-ellipsis")!.click();
    await expect.element(placeholder).toBeVisible();
    const data = new DataTransfer();
    const copied = document.body.dispatchEvent(new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: data }));
    expect(copied).toBe(false);
    expect(data.getData("text/plain")).toBe(code.slice(code.indexOf("        {") + 8, code.indexOf("        }") + 9));
  } finally {
    selection.removeAllRanges();
  }

  const row = open.closest("[data-bracket-row]")!.querySelector("[data-bracket-text]")!;
  range.selectNodeContents(row);
  selection.addRange(range);
  try {
    const data = new DataTransfer();
    document.body.dispatchEvent(new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: data }));
    expect(data.getData("text/plain")).toBe(code.slice(code.indexOf("        {"), code.indexOf("        }") + 9));
  } finally {
    selection.removeAllRanges();
  }

  const sourceRows = root.querySelectorAll("[data-bracket-text]");
  range.setStart(sourceRows[1]!, 0);
  range.setEnd(sourceRows[3]!, sourceRows[3]!.childNodes.length);
  selection.addRange(range);
  try {
    const data = new DataTransfer();
    document.body.dispatchEvent(new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: data }));
    expect(data.getData("text/plain")).toBe(code.slice(code.indexOf('    "slots"'), code.lastIndexOf("\n}")));
  } finally {
    selection.removeAllRanges();
  }
});

it("opens a fold from either bracket or the ellipsis", async () => {
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text={"```json\n" + json + "\n```"} />,
    { router: false },
  );
  const root = document.querySelector(".bracket-source")!;
  for (const selector of [
    '[data-fold-expand] [data-bracket-glyph="open"]',
    '[data-fold-expand] [data-bracket-glyph="close"]',
    ".bracket-ellipsis",
  ]) {
    const fold = screen.getByRole("button", { name: "Fold [ on line 4" });
    await fold.click();
    await expect.element(screen.getByRole("button", { name: "Expand folded code" })).toBeVisible();
    const target = root.querySelector<HTMLElement>(selector)!;
    expect(getComputedStyle(target).cursor).toBe("pointer");
    target.click();
    await expect.element(fold).toBeVisible();
  }
});

it("folds Python delimiters while ignoring strings and comments", async () => {
  const source = 'shipment = dispatch(\n    # A fake close )\n    "label [42]",\n    batches=[\n        {"items": [(10, 20)]},\n    ],\n)';
  for (const language of ["python", "py"]) {
    await using screen = await render(
      <ChatMarkdown cwd={undefined} text={"```" + language + "\n" + source + "\n```"} />,
      { router: false },
    );
    await expect.element(screen.getByRole("button", { name: "Fold ( on line 1" })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Fold [ on line 4" })).toBeVisible();
    const block = document.querySelector(".scopefold-code-block")!;
    expect(block.querySelectorAll(".bracket-fold")).toHaveLength(2);
    expect(block.querySelector('[data-bracket-row]:nth-child(2) [data-pair]')).toBeNull();
    expect(block.querySelector('[data-bracket-row]:nth-child(3) [data-pair]')).toBeNull();
  }
});

it("folds Python indentation suites independently of delimiter pairs", async () => {
  const code = 'if ready: # Keep the header\n    for item in batch:\n        result = item\n    state = "done"\n    # In the suite\nelse:\n    state = "waiting"\nstatus = state';
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text={"```python\n" + code + "\n```"} />,
    { router: false },
  );
  const parent = screen.getByRole("button", { name: "Fold suite on line 1" });
  const child = screen.getByRole("button", { name: "Fold suite on line 2" });
  const sibling = screen.getByRole("button", { name: "Fold suite on line 6" });
  await expect.element(parent).toBeVisible();
  await expect.element(child).toBeVisible();
  const source = document.querySelector(".bracket-source")!;
  const header = source.querySelector('[data-bracket-row="0"] [data-bracket-text]')!;
  const bounds = header.getBoundingClientRect();
  header.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: bounds.left + 2, clientY: bounds.top + 4 }));
  expect(source.querySelector(".bracket-connected")).not.toBeNull();
  await child.click();
  await expect.element(screen.getByRole("button", { name: "Expand suite on line 2" })).toBeVisible();
  expect(source.textContent).toContain('state = "done"');
  expect(source.textContent).not.toContain("result = item");
  await parent.click();
  await expect.element(screen.getByRole("button", { name: "Expand suite on line 1" })).toBeVisible();
  await expect.element(sibling).toBeVisible();
  expect(source.textContent).toContain("Keep the header");
  expect(source.textContent).not.toContain('state = "done"');
  expect(source.textContent).not.toContain("In the suite");
  expect(source.textContent).toContain("status = state");
});

it("keeps a multiline Python header and unindented docstring text in their suite", async () => {
  const code = 'def example(\n    first,\n    second,\n):\n    """Start\nUnindented string content\n    """\n    return first\nafter = 1';
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text={"```python\n" + code + "\n```"} />,
    { router: false },
  );
  await screen.getByRole("button", { name: "Fold suite on line 4" }).click();
  await expect.element(screen.getByRole("button", { name: "Expand suite on line 4" })).toBeVisible();
  const source = document.querySelector(".bracket-source")!;
  expect(source.textContent).toContain("second,");
  expect(source.textContent).not.toContain("Unindented string content");
  expect(source.textContent).not.toContain("return first");
  expect(source.textContent).toContain("after = 1");
});
