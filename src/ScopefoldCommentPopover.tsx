import type { EditorView } from "@codemirror/view";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { MessageSquareIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";

import { Button } from "~/components/ui/button";
import { usePortalContainer } from "~/components/ui/portal-container";
import { resolveSelectionToolbarMaxWidth, resolveSelectionToolbarPosition } from "~/lib/selectionActions";
import { SpeechTextField, TextFieldSpeechControls, type TextFieldSpeech } from "~/speech/useTextFieldSpeech";

export type CommentSpeechOptions = {
  environmentId: EnvironmentId;
  projectId: ProjectId | undefined;
  ownerKey: string;
};

export function ScopefoldCommentPopover({
  editor,
  anchor,
  draft,
  layer,
  speech,
  onOpen,
  onClose,
  onPost,
}: {
  editor: EditorView;
  anchor: { from: number; to: number };
  draft: boolean;
  layer: RefObject<HTMLDivElement | null>;
  speech: CommentSpeechOptions | undefined;
  onOpen(): void;
  onClose(restoreFocus: boolean): void;
  onPost(text: string): void;
}) {
  const document = editor.dom.ownerDocument;
  const portal = usePortalContainer();
  const composer = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");

  useLayoutEffect(() => {
    const view = document.defaultView;
    const element = draft ? composer.current : layer.current;
    if (!view || !element) return;
    const position = () => {
      const viewport = { width: view.innerWidth, height: view.innerHeight };
      const editorBounds = editor.scrollDOM.getBoundingClientRect();
      const start = editor.coordsAtPos(anchor.from, 1);
      const end = editor.coordsAtPos(anchor.to, -1);
      const top = Math.max(start?.top ?? editorBounds.top, editorBounds.top, 0);
      const bottom = Math.min(end?.bottom ?? editorBounds.bottom, editorBounds.bottom, viewport.height);
      const bounds = draft
        ? { left: 0, top: 0, right: viewport.width, bottom: viewport.height }
        : editorBounds;
      element.style.visibility = draft || bottom > top ? "visible" : "hidden";
      element.style.maxWidth = `${resolveSelectionToolbarMaxWidth({ bounds, viewport })}px`;
      const { x, y } = resolveSelectionToolbarPosition({
        bounds,
        viewport,
        selection: { top, bottom },
        anchorLeft: Math.max(start?.left ?? editor.contentDOM.getBoundingClientRect().left, editorBounds.left),
        size: { width: element.offsetWidth, height: element.offsetHeight },
      });
      element.style.left = `${x}px`;
      element.style.top = `${y}px`;
    };
    position();
    const resize = new ResizeObserver(position);
    resize.observe(element);
    resize.observe(editor.scrollDOM);
    view.addEventListener("scroll", position, true);
    view.addEventListener("resize", position);
    return () => {
      resize.disconnect();
      view.removeEventListener("scroll", position, true);
      view.removeEventListener("resize", position);
    };
  }, [anchor, document, draft, editor, layer]);

  useLayoutEffect(() => {
    if (draft) input.current?.focus({ preventScroll: true });
  }, [draft]);

  const renderComposer = (dictation?: TextFieldSpeech) => (
    <form
      ref={composer}
      role="dialog"
      aria-label="Comment on selection"
      className="fixed z-50 w-80 rounded-lg border border-border bg-popover p-2 text-popover-foreground shadow-lg"
      onSubmit={(event) => {
        event.preventDefault();
        const submit = (value: string) => {
          if (value.trim()) onPost(value.trim());
        };
        if (dictation) dictation.submitAfterDictation(submit);
        else submit(text);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Escape") {
          event.preventDefault();
          if (dictation && dictation.state.phase !== "idle") dictation.cancel();
          else onClose(true);
        } else if (event.key === "Enter" && event.target === input.current && !event.shiftKey && !event.altKey) {
          event.preventDefault();
          composer.current?.requestSubmit();
        }
      }}
    >
      <textarea
        ref={input}
        aria-label="Comment"
        placeholder="Add a comment…"
        className="field-sizing-content block max-h-40 min-h-16 w-full resize-none bg-transparent px-1 py-1.5 text-base outline-none placeholder:text-muted-foreground sm:text-sm"
        rows={2}
        readOnly={dictation?.freezesEditor}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="mt-2 flex items-center justify-end gap-2">
        {dictation ? <TextFieldSpeechControls speech={dictation} /> : null}
        <Button size="xs" variant="outline" onClick={() => onClose(true)}>
          Cancel
        </Button>
        <Button size="xs" type="submit" disabled={dictation?.preparing || (!dictation?.blocksSubmission && !text.trim())}>
          Post comment
        </Button>
      </div>
    </form>
  );

  return createPortal(
    draft ? (
      speech ? (
        <SpeechTextField {...speech} text={text} textareaRef={input} onTextChange={setText}>
          {renderComposer}
        </SpeechTextField>
      ) : renderComposer()
    ) : (
      <div
        ref={layer}
        role="toolbar"
        aria-label="Selection actions"
        className="fixed z-50 flex flex-wrap rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
        onPointerDown={(event) => event.preventDefault()}
        onBlur={(event) => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) onClose(false);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          onClose(true);
        }}
      >
        <Button size="sm" variant="ghost" onClick={onOpen}>
          <MessageSquareIcon aria-hidden="true" />
          Comment
        </Button>
      </div>
    ),
    portal ?? document.body,
  );
}
