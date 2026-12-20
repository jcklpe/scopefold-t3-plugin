import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { foldedRanges, unfoldEffect } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, StateEffect, type Text } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  gutter,
  GutterMarker,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { createPositionMemory, PreviewPositionKey } from "../files/previewPosition";
import { createEditorFoldAnimation } from "./animateEditorFold";
import { loadBracketLanguage } from "./BracketGuideBlock";
import { getBracketLanguage } from "./languages";
import { scopefoldEditorExtensions, setScopefoldParser } from "./scopefoldEditorExtensions";
import { ScopefoldCommentPopover, type CommentSpeechOptions } from "./ScopefoldCommentPopover";
import "./scopefoldEditor.css";

export type ScopefoldEditorHandle = {
  focus(options?: { lineNumber?: number | "first-visible"; preventScroll?: boolean }): void;
  getViewState(): { selections: readonly unknown[] };
};

type Props = {
  contents: string;
  language: string;
  theme: string;
  wordWrap: boolean;
  revealLine: number | null;
  revealRequestId: number;
  onChange(contents: string, mapLine: (line: number) => number): void;
  onComment(range: { start: number; end: number }, text: string): void;
  commentSpeech?: CommentSpeechOptions;
  onEditorChange(editor: ScopefoldEditorHandle | null): void;
};

class CommentMarker extends GutterMarker {
  override toDOM(view: EditorView) {
    const glyph = view.dom.ownerDocument.createElement("span");
    glyph.className = "scopefold-comment-glyph";
    glyph.title = "Comment on code";
    glyph.textContent = "+";
    return glyph;
  }
}

const marker = new CommentMarker();
const positions = createPositionMemory<number>();
const normalize = (text: string) => text.replace(/\r\n?/g, "\n");
type CommentAnchor = { from: number; to: number; doc: Text };

function commentAnchor(editor: EditorView, position?: number): CommentAnchor {
  const { doc, selection } = editor.state;
  if (position === undefined && !selection.main.empty) {
    const { from, to } = selection.main;
    return { from, to, doc };
  }
  const line = doc.lineAt(position ?? selection.main.from);
  return { from: line.from, to: line.to, doc };
}

function showLine(view: EditorView, requested: number) {
  const line = view.state.doc.line(Math.min(view.state.doc.lines, Math.max(1, requested)));
  const effects: StateEffect<unknown>[] = [];
  foldedRanges(view.state).between(line.from, line.from, (from, to) => {
    if (from <= line.from && to > line.from) effects.push(unfoldEffect.of({ from, to }));
  });
  effects.push(EditorView.scrollIntoView(line.from, { y: "center" }));
  view.dispatch({ selection: { anchor: line.from }, effects });
}

export function ScopefoldEditor(props: Props) {
  const positionKey = useContext(PreviewPositionKey);
  const parent = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const current = useRef(props);
  current.current = props;
  const lineEnding = useRef("\n");
  const [selection, setSelection] = useState<CommentAnchor>();
  const [draft, setDraft] = useState<CommentAnchor>();
  const layer = useRef<HTMLDivElement>(null);

  const openComment = useCallback((editor: EditorView, position?: number) => {
    const anchor = commentAnchor(editor, position);
    if (position !== undefined || editor.state.selection.main.empty) {
      editor.dispatch({ selection: { anchor: anchor.from, head: anchor.to } });
    }
    setDraft(anchor);
    setSelection(undefined);
  }, []);
  const wrap = useMemo(() => new Compartment(), []);
  const parser = useRef<Parameters<typeof setScopefoldParser.of>[0] | null>(null);
  const extensions = useMemo(
    () => [
      EditorState.tabSize.of(4),
      drawSelection(),
      history(),
      lineNumbers(),
      search(),
      highlightSelectionMatches(),
      keymap.of([
        {
          key: "Mod-Alt-m",
          run(editor) {
            openComment(editor);
            return true;
          },
        },
        {
          key: "Tab",
          run() {
            const button = layer.current?.querySelector("button");
            if (!button) return false;
            button.focus({ preventScroll: true });
            return true;
          },
        },
        {
          key: "Escape",
          run() {
            if (!layer.current) return false;
            setSelection(undefined);
            return true;
          },
        },
        ...searchKeymap,
        ...historyKeymap,
        ...defaultKeymap,
      ]),
      scopefoldEditorExtensions,
      EditorView.contentAttributes.of({ "aria-label": "File contents", spellcheck: "false" }),
      gutter({
        class: "scopefold-editor-comment-gutter",
        lineMarker: () => marker,
        domEventHandlers: {
          mousedown(editor, block, event) {
            if ((event as MouseEvent).button !== 0) return false;
            event.preventDefault();
            openComment(editor, block.from);
            return true;
          },
        },
      }),
      EditorView.updateListener.of((update) => {
        if (update.selectionSet || update.focusChanged || update.docChanged) {
          const { view, state } = update;
          if (view.hasFocus && !state.selection.main.empty) {
            setSelection(commentAnchor(view));
          } else if (!layer.current?.contains(view.dom.ownerDocument.activeElement)) {
            setSelection(undefined);
          }
        }
        if (!update.docChanged) return;
        setDraft(undefined);
        const text = update.state.doc.toString().replaceAll("\n", lineEnding.current);
        current.current.onChange(text, (line) => {
          const old = update.startState.doc.line(
            Math.min(Math.max(line, 1), update.startState.doc.lines),
          );
          return update.state.doc.lineAt(update.changes.mapPos(old.from, 1)).number;
        });
      }),
    ],
    [openComment],
  );

  function stateFor(text: string) {
    lineEnding.current = text.match(/\r\n|\r|\n/)?.[0] ?? "\n";
    return EditorState.create({
      doc: normalize(text),
      extensions: [...extensions, wrap.of(current.current.wordWrap ? EditorView.lineWrapping : [])],
    });
  }

  useLayoutEffect(() => {
    if (!parent.current) return;
    const foldAnimation = createEditorFoldAnimation();
    const editor = new EditorView({
      parent: parent.current,
      state: stateFor(current.current.contents),
      dispatchTransactions: foldAnimation.update,
    });
    view.current = editor;
    const previousScroll = positions.get(positionKey);
    if (previousScroll !== undefined && current.current.revealLine === null) {
      editor.requestMeasure({
        read: () => previousScroll,
        write: (scrollTop) => {
          editor.scrollDOM.scrollTop = scrollTop;
        },
      });
    }
    current.current.onEditorChange({
      focus(options) {
        if (typeof options?.lineNumber === "number") showLine(editor, options.lineNumber);
        editor.focus();
      },
      getViewState: () => ({ selections: editor.state.selection.ranges }),
    });
    return () => {
      foldAnimation.cancel();
      positions.set(positionKey, editor.scrollDOM.scrollTop);
      view.current = null;
      current.current.onEditorChange(null);
      editor.destroy();
    };
  }, [extensions, positionKey, wrap]);

  useEffect(() => {
    const editor = view.current;
    if (!editor || normalize(props.contents) === editor.state.doc.toString()) return;
    // An external reload begins a fresh undo history, so undo cannot write the old disk revision back.
    const hadFocus = editor.hasFocus;
    setDraft(undefined);
    setSelection(undefined);
    const scrollTop = editor.scrollDOM.scrollTop;
    editor.setState(stateFor(props.contents));
    if (parser.current) editor.dispatch({ effects: setScopefoldParser.of(parser.current) });
    editor.scrollDOM.scrollTop = scrollTop;
    if (hadFocus) editor.focus();
  }, [props.contents]);

  useEffect(() => {
    const adapter = getBracketLanguage(props.language);
    if (!adapter) return;
    let cancelled = false;
    void loadBracketLanguage(adapter, props.theme).then((tokenize) => {
      if (cancelled || !tokenize || !view.current) return;
      parser.current = { adapter, language: props.language, tokenize };
      view.current.dispatch({ effects: setScopefoldParser.of(parser.current) });
    });
    return () => {
      cancelled = true;
    };
  }, [props.language, props.theme]);

  useEffect(() => {
    view.current?.dispatch({
      effects: wrap.reconfigure(props.wordWrap ? EditorView.lineWrapping : []),
    });
  }, [props.wordWrap, wrap]);

  useEffect(() => {
    if (view.current && props.revealLine !== null) showLine(view.current, props.revealLine);
  }, [props.revealLine, props.revealRequestId]);

  const anchor = draft ?? selection;
  const editor = view.current;
  const close = (restoreFocus: boolean) => {
    setDraft(undefined);
    setSelection(undefined);
    if (draft && editor && draft.doc === editor.state.doc) {
      editor.dispatch({ selection: { anchor: editor.state.selection.main.head } });
      if (restoreFocus) editor.focus();
    } else if (restoreFocus) editor?.focus();
  };

  return (
    <>
      <div
        ref={parent}
        className="scopefold-source-editor min-h-0 flex-1"
        data-comment-open={draft ? "" : undefined}
      />
      {editor && anchor && anchor.doc === editor.state.doc && (
        <ScopefoldCommentPopover
          editor={editor}
          anchor={anchor}
          draft={Boolean(draft)}
          layer={layer}
          speech={props.commentSpeech}
          onOpen={() => openComment(editor)}
          onClose={close}
          onPost={(text) => {
            props.onComment({
              start: anchor.doc.lineAt(anchor.from).number,
              end: anchor.doc.lineAt(Math.max(anchor.from, anchor.to - 1)).number,
            }, text);
            close(true);
          }}
        />
      )}
    </>
  );
}
