import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { foldedRanges, unfoldEffect } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, type StateEffect } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  gutter,
  GutterMarker,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef } from "react";

import { createPositionMemory, PreviewPositionKey } from "../files/previewPosition";
import { createEditorFoldAnimation } from "./animateEditorFold";
import { loadBracketLanguage } from "./BracketGuideBlock";
import { getBracketLanguage } from "./languages";
import { scopefoldEditorExtensions, setScopefoldParser } from "./scopefoldEditorExtensions";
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
  onComment(range: { start: number; end: number }): void;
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
            const { doc, selection } = editor.state;
            const { from, to } = selection.main;
            editor.contentDOM.blur();
            current.current.onComment({
              start: doc.lineAt(from).number,
              end: doc.lineAt(Math.max(from, to - 1)).number,
            });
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
            const { doc, selection } = editor.state;
            const selected = selection.main;
            const start = doc.lineAt(selected.empty ? block.from : selected.from).number;
            const end = doc.lineAt(
              selected.empty ? block.from : Math.max(selected.from, selected.to - 1),
            ).number;
            editor.contentDOM.blur();
            current.current.onComment({ start, end });
            return true;
          },
        },
      }),
      EditorView.updateListener.of((update) => {
        if (!update.docChanged) return;
        const text = update.state.doc.toString().replaceAll("\n", lineEnding.current);
        current.current.onChange(text, (line) => {
          const old = update.startState.doc.line(
            Math.min(Math.max(line, 1), update.startState.doc.lines),
          );
          return update.state.doc.lineAt(update.changes.mapPos(old.from, 1)).number;
        });
      }),
    ],
    [],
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

  return <div ref={parent} className="scopefold-source-editor min-h-0 flex-1" />;
}
