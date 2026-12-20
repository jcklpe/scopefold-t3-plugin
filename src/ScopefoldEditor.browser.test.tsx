import { EditorView } from "@codemirror/view";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ScopefoldEditor } from "./ScopefoldEditor";

it("keeps the source available to copy and save while a range is folded", async () => {
  const contents = '{\n  "items": [\n    42\n  ],\n  "last": 1\n}\n';
  const onChange = vi.fn();
  await using screen = await render(
    <div style={{ height: 360, display: "flex", flexDirection: "column" }}>
      <ScopefoldEditor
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
    Array.from(screen.container.querySelectorAll<HTMLElement>(".scopefold-editor-chevron")).filter(
      (element) => element.textContent === "⌄",
    );
  await expect.poll(() => openFolds().length).toBe(2);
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
      <ScopefoldEditor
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
  const path = screen.container.querySelector("[data-scopefold-active-guide]")!;
  await expect.poll(() => path.getAttribute("d")).toContain(" H ");
  const [x, join, bridge, rail, bottom] = path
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

it("offers Comment beside a selection and passes the selected lines to the draft", async () => {
  const contents = '{\n  "one": 1,\n  "two": 2\n}\n';
  const onComment = vi.fn();
  await using screen = await render(
    <div style={{ height: 360, display: "flex", flexDirection: "column" }}>
      <ScopefoldEditor
        contents={contents}
        language="json"
        theme="pierre-dark"
        wordWrap={false}
        revealLine={null}
        revealRequestId={0}
        onChange={() => {}}
        onComment={onComment}
        onEditorChange={() => {}}
      />
    </div>,
  );
  const textbox = screen.getByRole("textbox", { name: "File contents" });
  await textbox.click();
  const editor = EditorView.findFromDOM(
    screen.container.querySelector<HTMLElement>(".cm-content")!,
  )!;
  editor.dispatch({
    selection: { anchor: editor.state.doc.line(2).from, head: editor.state.doc.line(4).from },
  });
  const action = screen.getByRole("button", { name: "Comment on selection" });
  await expect.element(action).toBeVisible();
  expect(onComment).not.toHaveBeenCalled();
  await action.click();
  expect(onComment).toHaveBeenCalledExactlyOnceWith({ start: 2, end: 3 });
  await expect.element(action).not.toBeInTheDocument();
});
