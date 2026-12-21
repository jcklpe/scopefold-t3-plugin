import {
  codeFolding,
  foldEffect,
  foldedRanges,
  foldKeymap,
  foldService,
  unfoldEffect,
} from "@codemirror/language";
import { countColumn, StateEffect, StateField, type EditorState } from "@codemirror/state";
import { Decoration, EditorView, keymap, WidgetType, type DecorationSet } from "@codemirror/view";

import { tokenMarks } from "../code-mirror/sourceSyntax";
import { canShowBracketGuides } from "./BracketGuideBlock";
import { editorGuide, type EditorScope } from "./editorGuide";
import { matchBrackets, type BracketLanguage, type BracketPair, type CodeToken } from "./model";

type Tokenize = (source: string) => readonly CodeToken[];
type Parser = { language: string; adapter: BracketLanguage; tokenize: Tokenize };
type Model = {
  scopes: EditorScope[];
  tokens: readonly CodeToken[];
  foldable: ReadonlyMap<number, EditorScope>;
};
type SourceState = {
  parser: Parser | null;
  model: Model;
  hovered: number | null;
  decorations: DecorationSet;
};

export const setScopefoldParser = StateEffect.define<Parser>();
const hoverScope = StateEffect.define<number | null>();
const emptyModel: Model = { scopes: [], tokens: [], foldable: new Map() };

function buildModel(state: EditorState, parser: Parser | null): Model {
  if (!parser || state.doc.length > 36_000) return emptyModel;
  const source = state.doc.toString();
  if (!canShowBracketGuides(parser.language, source)) return emptyModel;
  const tokens = parser.tokenize(source);
  const { adapter } = parser;
  const pairs = matchBrackets(source, adapter.rules, adapter.ignore?.(source, tokens) ?? []);
  const suites = adapter.suites?.(source, tokens, pairs) ?? [];
  const scopes = [...pairs, ...suites].map((pair) => {
    const line = state.doc.lineAt(pair.open.start);
    const indent = line.text.match(/^[\t ]*/)?.[0] ?? "";
    return {
      pair,
      first: line.number,
      last: state.doc.lineAt(pair.close.start).number,
      indent: pair.suite?.headerIndent ?? countColumn(indent, state.tabSize),
    };
  });
  const overrides = adapter.decorate?.(source, tokens, pairs) ?? [];
  return { scopes, tokens: [...tokens, ...overrides], foldable: foldableScopes(scopes) };
}

function bracketMark(pair: BracketPair, side: "open" | "close", folded: boolean) {
  return Decoration.mark({
    class: "scopefold-editor-bracket",
    attributes: {
      "data-scopefold-pair": String(pair.open.start),
      "data-scopefold-edge": `${pair.open.start}:${side}`,
      ...(folded ? { "data-scopefold-folded": "" } : {}),
      style: `--scopefold-bracket-color:${pair.color}`,
    },
  }).range(pair[side].start, pair[side].end);
}

function foldableScopes(scopes: readonly EditorScope[]) {
  const controls = new Map<number, EditorScope>();
  for (const scope of scopes) {
    const { pair, first } = scope;
    if (!pair.multiline || pair.open.end >= pair.close.start) continue;
    const previous = controls.get(first);
    if (!previous || pair.close.start > previous.pair.close.start) controls.set(first, scope);
  }
  return controls;
}

class ScopeFoldControl extends WidgetType {
  constructor(readonly scope: EditorScope, readonly folded: boolean) { super(); }

  override eq(other: ScopeFoldControl) {
    const { pair, first, indent } = this.scope;
    return this.folded === other.folded &&
      first === other.scope.first && indent === other.scope.indent &&
      pair.color === other.scope.pair.color && pair.open.start === other.scope.pair.open.start &&
      pair.open.end === other.scope.pair.open.end && pair.close.start === other.scope.pair.close.start;
  }

  override toDOM(view: EditorView) {
    const { pair, first, indent } = this.scope;
    const document = view.dom.ownerDocument;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "scopefold-editor-chevron";
    button.style.setProperty("--scopefold-indent", String(indent));
    button.style.setProperty("--scopefold-bracket-color", pair.color);
    button.dataset.scopefoldPair = String(pair.open.start);
    button.dataset.foldState = this.folded ? "collapsed" : "expanded";
    button.setAttribute("aria-expanded", String(!this.folded));
    button.title = this.folded ? "Unfold line" : "Fold line";
    button.setAttribute("aria-label", `${button.title} ${first}`);
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("pointerenter", () => setHovered(view, pair.open.start));
    button.addEventListener("pointerleave", () => setHovered(view, null));
    button.addEventListener("focus", () => setHovered(view, pair.open.start));
    button.addEventListener("blur", () => setHovered(view, null));
    button.addEventListener("click", () => {
      const range = { from: pair.open.end, to: pair.close.start };
      view.dispatch({ effects: this.folded ? unfoldEffect.of(range) : foldEffect.of(range) });
      view.focus();
    });
    return button;
  }
}

function decorate(state: EditorState, model: Model): DecorationSet {
  const marks = tokenMarks(state, model.tokens);
  for (const { pair } of model.scopes) {
    if (pair.suite) continue;
    const folded = pair.multiline && Boolean(findFold(state, pair.open.end, pair.close.start));
    marks.push(bracketMark(pair, "open", folded), bracketMark(pair, "close", folded));
  }
  for (const scope of model.foldable.values()) {
    const { pair, first } = scope;
    const folded = Boolean(findFold(state, pair.open.end, pair.close.start));
    marks.push(Decoration.widget({
      widget: new ScopeFoldControl(scope, folded),
      side: -1,
    }).range(state.doc.line(first).from));
  }
  return Decoration.set(marks, true);
}

function findFold(
  state: EditorState,
  from: number,
  to: number,
): { from: number; to: number } | undefined {
  let range: { from: number; to: number } | undefined;
  foldedRanges(state).between(from, from, (start, end) => {
    if (start === from && end === to) range = { from, to };
  });
  return range;
}

const sourceField = StateField.define<SourceState>({
  create: () => ({ parser: null, model: emptyModel, hovered: null, decorations: Decoration.none }),
  update(previous, transaction) {
    let { parser, model, hovered } = previous;
    let changed = transaction.docChanged;
    let folded = false;
    for (const effect of transaction.effects) {
      if (effect.is(setScopefoldParser)) {
        parser = effect.value;
        changed = true;
      } else if (effect.is(hoverScope)) {
        hovered = effect.value;
      } else if (effect.is(foldEffect) || effect.is(unfoldEffect)) {
        folded = true;
      }
    }
    if (changed) {
      model = buildModel(transaction.state, parser);
      if (transaction.docChanged) hovered = null;
    }
    if (!changed && !folded && hovered === previous.hovered) return previous;
    return { parser, model, hovered, decorations: changed || folded ? decorate(transaction.state, model) : previous.decorations };
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
});

function setHovered(view: EditorView, id: number | null) {
  if (view.state.field(sourceField).hovered !== id) view.dispatch({ effects: hoverScope.of(id) });
}

function foldPlaceholder(view: EditorView, unfold: (event: Event) => void) {
  const button = view.dom.ownerDocument.createElement("button");
  button.type = "button";
  button.className = "scopefold-editor-ellipsis";
  button.textContent = "…";
  button.title = "Unfold code";
  button.setAttribute("aria-label", button.title);
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", unfold);
  return button;
}

const guides = editorGuide((state) => state.field(sourceField));

export const scopefoldEditorExtensions = [
  codeFolding({ placeholderDOM: foldPlaceholder }),
  sourceField,
  guides,
  EditorView.contentAttributes.of({ class: "scopefold-editor-content" }),
  foldService.of((state, lineStart) => {
    const line = state.doc.lineAt(lineStart);
    const scope = state.field(sourceField).model.foldable.get(line.number);
    return scope ? { from: scope.pair.open.end, to: scope.pair.close.start } : null;
  }),
  keymap.of(foldKeymap),
  EditorView.domEventHandlers({
    pointermove(event, view) {
      const target = event.target instanceof Element ? event.target : null;
      const glyph = target?.closest<HTMLElement>("[data-scopefold-pair]");
      if (glyph) {
        setHovered(view, Number(glyph.dataset.scopefoldPair));
        return false;
      }
      if (!target?.closest(".cm-line")) {
        setHovered(view, null);
        return false;
      }
      const band = view.plugin(guides)?.scopeAt(event.clientX, event.clientY);
      if (band !== undefined) {
        setHovered(view, band);
        return false;
      }
      const at = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
      const line = view.state.doc.lineAt(at).number;
      const active = view.state
        .field(sourceField)
        .model.scopes.filter(
          ({ pair, first }) => pair.multiline && first <= line && pair.close.end >= at,
        );
      active.sort((a, b) => b.pair.open.start - a.pair.open.start);
      setHovered(view, active[0]?.pair.open.start ?? null);
      return false;
    },
    pointerleave(_event, view) {
      setHovered(view, null);
    },
    click(event, view) {
      if (
        !view.state.selection.main.empty ||
        event.shiftKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return false;
      const target = event.target instanceof Element ? event.target : null;
      const glyph = target?.closest<HTMLElement>("[data-scopefold-folded]");
      if (!glyph) return false;
      const id = Number(glyph.dataset.scopefoldPair);
      const scope = view.state
        .field(sourceField)
        .model.scopes.find(({ pair }) => pair.open.start === id);
      if (!scope) return false;
      const range = findFold(view.state, scope.pair.open.end, scope.pair.close.start);
      if (!range) return false;
      view.dispatch({ effects: unfoldEffect.of(range) });
      return true;
    },
  }),
];
