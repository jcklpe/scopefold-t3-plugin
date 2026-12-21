import { EditorView } from "@codemirror/view";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import { CodeMirrorEditor } from "../code-mirror/CodeMirrorEditor";
import "./editorIntegration";

it("keeps the source available to copy and save while a range is folded", async () => {
  const contents = '{\n  "items": [\n    42\n  ],\n  "last": 1\n}\n';
  const onChange = vi.fn();
  await using screen = await render(
    <div style={{ height: 360, display: "flex", flexDirection: "column" }}>
      <CodeMirrorEditor
        contents={contents}
        language="json"
        theme="pierre-dark"
        wordWrap={false}
        revealLine={null}
        revealRequestId={0}
        onChange={onChange}
        onComment={() => {}}
        onEditorChange={() => {}}
      />
    </div>,
  );
  const openFolds = () =>
    screen.container.querySelectorAll<HTMLElement>('.scopefold-editor-chevron[data-fold-state="expanded"]');
  await expect.poll(() => openFolds().length, { timeout: 5000 }).toBe(2);
  await userEvent.click(openFolds()[1]!);
  await expect.element(screen.getByRole("button", { name: "Unfold code" })).toBeVisible();
  expect(onChange).not.toHaveBeenCalled();

  const editor = EditorView.findFromDOM(
    screen.container.querySelector<HTMLElement>(".cm-content")!,
  )!;
  expect(editor.contentDOM.textContent).not.toContain("42");
  expect(editor.state.doc.toString()).toBe(contents);
  editor.focus();
  editor.dispatch({ selection: { anchor: 0, head: editor.state.doc.length } });
  await expect
    .poll(() => editor.contentDOM.contains(document.getSelection()?.anchorNode ?? null))
    .toBe(true);
  const data = new DataTransfer();
  editor.contentDOM.dispatchEvent(
    new ClipboardEvent("copy", { bubbles: true, clipboardData: data }),
  );
  expect(data.getData("text/plain")).toBe(contents);

  const index = contents.indexOf('"last"');
  editor.dispatch({ changes: { from: index, insert: " " } });
  expect(onChange).toHaveBeenCalledWith(
    contents.slice(0, index) + " " + contents.slice(index),
    expect.any(Function),
  );
  await expect.element(screen.getByRole("button", { name: "Unfold code" })).toBeVisible();
});

it("routes an active guide under the code before its opening bracket", async () => {
  const contents = 'orders = [\n    {"slots": [\n        42,\n    ]},\n]\n';
  await using screen = await render(
    <div
      style={
        {
          height: 360,
          display: "flex",
          flexDirection: "column",
          "--diffs-font-size": "24px",
        } as React.CSSProperties
      }
    >
      <CodeMirrorEditor
        contents={contents}
        language="python"
        theme="pierre-dark"
        wordWrap={false}
        revealLine={null}
        revealRequestId={0}
        onChange={() => {}}
        onComment={() => {}}
        onEditorChange={() => {}}
      />
    </div>,
  );
  const open = contents.indexOf("[", contents.indexOf('"slots"'));
  const glyph = () =>
    screen.container.querySelector<HTMLElement>(`[data-scopefold-edge="${open}:open"]`);
  await expect.poll(glyph).not.toBeNull();
  glyph()!.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
  const path = () => screen.container.querySelector("[data-scopefold-active-guide]");
  await expect.poll(() => path()?.getAttribute("d")).toContain(" H ");
  const [x, join, bridge, rail, bottom] = path()!
    .getAttribute("d")!
    .match(/-?[\d.]+/g)!
    .map(Number);
  const editor = EditorView.findFromDOM(glyph()!)!;
  const origin = editor.dom.getBoundingClientRect().top;
  const prefix = editor.coordsAtPos(editor.state.doc.lineAt(open).from + 5, 1)!;
  expect(x).toBeGreaterThan(rail!);
  expect(bridge).toBeGreaterThan(join!);
  expect(bridge).toBeGreaterThanOrEqual(prefix.bottom - origin - 0.5);
  expect(bottom).toBeGreaterThan(bridge!);
});

it.each([
  { font: "monospace", fontSize: "13px", lineHeight: "1.5", wrapped: false },
  { font: '"Monaspace Xenon NF", monospace', fontSize: "24px", lineHeight: "1.7", wrapped: true },
])("aligns the fold chevron to the first visual row at $fontSize", async ({ font, fontSize, lineHeight, wrapped }) => {
  const contents = "orders_for_the_week_with_a_long_name = [\n    42,\n]\n";
  await using screen = await render(
    <div
      style={{
        height: 360,
        width: wrapped ? 260 : 500,
        display: "flex",
        flexDirection: "column",
        "--font-mono": font,
        "--diffs-font-size": fontSize,
        "--diffs-line-height": lineHeight,
      } as React.CSSProperties}
    >
      <CodeMirrorEditor
        contents={contents}
        language="python"
        theme="pierre-dark"
        wordWrap={wrapped}
        revealLine={null}
        revealRequestId={0}
        onChange={() => {}}
        onComment={() => {}}
        onEditorChange={() => {}}
      />
    </div>,
  );

  const marker = (state: "expanded" | "collapsed") =>
    Array.from(screen.container.querySelectorAll<HTMLElement>(
      `.scopefold-editor-chevron[data-fold-state="${state}"]`,
    )).find((element) => getComputedStyle(element).visibility === "visible");
  const offsetFromFirstRow = (chevron: HTMLElement) => {
    const firstLine = screen.container.querySelector<HTMLElement>(".cm-line")!;
    const visualLineHeight = Number.parseFloat(getComputedStyle(firstLine).lineHeight);
    const target = firstLine.getBoundingClientRect().top + Math.max(visualLineHeight, 20) / 2;
    const { top, height } = chevron.getBoundingClientRect();
    return Math.abs(top + height / 2 - target);
  };

  await expect.poll(() => marker("expanded"), { timeout: 5000 }).toBeDefined();
  if (wrapped) {
    const firstLine = screen.container.querySelector<HTMLElement>(".cm-line")!;
    expect(firstLine.getBoundingClientRect().height).toBeGreaterThan(
      Number.parseFloat(getComputedStyle(firstLine).lineHeight) * 1.5,
    );
  }
  await expect.poll(() => offsetFromFirstRow(marker("expanded")!)).toBeLessThan(1);

  await userEvent.click(marker("expanded")!);
  await expect.poll(() => marker("collapsed")).toBeDefined();
  await expect.poll(() => offsetFromFirstRow(marker("collapsed")!)).toBeLessThan(1);
});

it("places Python suite controls at their own indentation and tints the body", async () => {
  const contents = 'def count_ready(orders):\n    for order in orders:\n        if order["ready"]:\n            return True\n';
  await using screen = await render(
    <div style={{ height: 360, display: "flex", flexDirection: "column" }}>
      <CodeMirrorEditor
        contents={contents}
        language="python"
        theme="pierre-dark"
        wordWrap={false}
        revealLine={null}
        revealRequestId={0}
        onChange={() => {}}
        onComment={() => {}}
        onEditorChange={() => {}}
      />
    </div>,
  );
  const controls = () => Array.from(screen.container.querySelectorAll<HTMLButtonElement>(".scopefold-editor-chevron"));
  await expect.poll(() => controls().length, { timeout: 5000 }).toBe(3);
  const [outer, loop, condition] = controls();
  expect(loop!.getBoundingClientRect().left).toBeGreaterThan(outer!.getBoundingClientRect().left);
  expect(condition!.getBoundingClientRect().left).toBeGreaterThan(loop!.getBoundingClientRect().left);
  expect(condition!.style.getPropertyValue("--scopefold-bracket-color")).not.toBe(
    outer!.style.getPropertyValue("--scopefold-bracket-color"),
  );
  const id = outer!.dataset.scopefoldPair;
  const guides = () => screen.container.querySelectorAll("[data-scopefold-guide]");
  await expect.poll(() => guides().length).toBe(3);
  expect(guides()[0]!.getAttribute("stroke-dasharray")).toBeTruthy();

  outer!.dispatchEvent(new PointerEvent("pointerenter"));
  const active = () => screen.container.querySelector(`[data-scopefold-guide="${id}"][data-scopefold-active-guide]`);
  await expect.poll(active).not.toBeNull();
  expect(active()!.getAttribute("d")).toContain(" H ");
  expect(guides()[1]!.getAttribute("stroke-dasharray")).toBeNull();

  const band = screen.container.querySelector(`[data-scopefold-tint="${id}"]`)!;
  const editor = EditorView.findFromDOM(outer!)!;
  const origin = editor.dom.getBoundingClientRect().top;
  const header = outer!.closest(".cm-line")!.getBoundingClientRect();
  expect(origin + Number(band.getAttribute("y"))).toBeGreaterThanOrEqual(header.bottom - 0.5);
  await userEvent.click(condition!);
  await expect.element(screen.getByRole("button", { name: "Unfold code" })).toBeVisible();
  expect(editor.state.doc.toString()).toBe(contents);
});

it("rejoins the closing curly bracket after an animated unfold", async () => {
  const contents = 'orders = [\n    {\n        "name": "Primary",\n        "slots": [\n            42,\n        ],\n    },\n]\n';
  await using screen = await render(
    <div style={{ height: 420, display: "flex", flexDirection: "column", "--diffs-font-size": "24px" } as React.CSSProperties}>
      <CodeMirrorEditor
        contents={contents}
        language="python"
        theme="pierre-dark"
        wordWrap={false}
        revealLine={null}
        revealRequestId={0}
        onChange={() => {}}
        onComment={() => {}}
        onEditorChange={() => {}}
      />
    </div>,
  );
  const open = contents.indexOf("{");
  const control = () => screen.container.querySelector<HTMLButtonElement>(`.scopefold-editor-chevron[data-scopefold-pair="${open}"]`)!;
  const activePath = () => screen.container.querySelector<SVGPathElement>(`[data-scopefold-guide="${open}"][data-scopefold-active-guide]`);
  const hover = () => control().dispatchEvent(new PointerEvent("pointerenter"));
  const closingGap = () => {
    const path = activePath()!;
    const glyph = screen.container.querySelector(`[data-scopefold-edge="${open}:close"]`)!;
    const layer = path.ownerSVGElement!.getBoundingClientRect();
    return layer.top + path.getPointAtLength(path.getTotalLength()).y - glyph.getBoundingClientRect().bottom;
  };
  const movingRows = () => screen.container.querySelector(".cm-content")!.getAnimations({ subtree: true }).length;

  await expect.poll(control, { timeout: 5000 }).not.toBeNull();
  hover();
  await expect.poll(activePath).not.toBeNull();
  const originalGap = closingGap();
  await act(() => control().click());
  await expect.poll(() => control().dataset.foldState).toBe("collapsed");
  await expect.poll(movingRows).toBe(0);
  await act(() => control().click());
  await expect.poll(movingRows).toBeGreaterThan(0);
  control().dispatchEvent(new PointerEvent("pointerleave"));
  await expect.poll(activePath).toBeNull();
  hover();
  await expect.poll(activePath).not.toBeNull();
  await expect.poll(movingRows).toBe(0);
  await expect.poll(() => Math.abs(closingGap() - originalGap)).toBeLessThan(1);
});
