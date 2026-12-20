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
