import {
  codeFolding,
  foldEffect,
  foldGutter,
  foldedRanges,
  foldKeymap,
  foldService,
  unfoldEffect,
} from "@codemirror/language";
import { countColumn, StateEffect, StateField, type EditorState } from "@codemirror/state";
import { Decoration, EditorView, keymap, type DecorationSet } from "@codemirror/view";

import { tokenMarks } from "../code-mirror/sourceSyntax";
import { canShowBracketGuides } from "./BracketGuideBlock";
import { editorGuide } from "./editorGuide";
import {
  isDescendant,
  matchBrackets,
  type BracketLanguage,
  type BracketPair,
  type CodeToken,
} from "./model";

type Tokenize = (source: string) => readonly CodeToken[];
type Parser = { language: string; adapter: BracketLanguage; tokenize: Tokenize };
type Scope = { pair: BracketPair; first: number; last: number; rail: number };
type Model = { scopes: Scope[]; tokens: readonly CodeToken[] };
type SourceState = {
  parser: Parser | null;
  model: Model;
  hovered: number | null;
  decorations: DecorationSet;
};

export const setScopefoldParser = StateEffect.define<Parser>();
const hoverScope = StateEffect.define<number | null>();
const emptyModel: Model = { scopes: [], tokens: [] };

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
      rail: Math.max(0, (pair.suite?.bodyIndent ?? countColumn(indent, state.tabSize)) - 1),
    };
  });
  const overrides = adapter.decorate?.(source, tokens, pairs) ?? [];
  return { scopes, tokens: [...tokens, ...overrides] };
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

function decorate(state: EditorState, model: Model, hovered: number | null): DecorationSet {
  const marks = tokenMarks(state, model.tokens);
  const parent = model.scopes.find(({ pair }) => pair.open.start === hovered)?.pair;
  const rows = new Map<number, string[]>();
  for (const { pair, first, last, rail } of model.scopes) {
    const active = pair === parent;
    const folded = pair.multiline && Boolean(findFold(state, pair.open.end, pair.close.start));
    if (!pair.suite) {
      marks.push(bracketMark(pair, "open", folded), bracketMark(pair, "close", folded));
    }
    if (!pair.multiline || folded) continue;

    const solid = active || (parent && isDescendant(parent, pair));
    const color = solid ? pair.color : `color-mix(in srgb, ${pair.color} 68%, transparent)`;
    const guide = solid
      ? `linear-gradient(${color},${color})`
      : `repeating-linear-gradient(to bottom,${color} 0 2px,transparent 2px 4px)`;
    for (let number = first; number <= last; number++) {
      const layers = rows.get(number) ?? [];
      const isOpen = number === first;
      const isClose = number === last;
      const x = `calc(4px + ${rail}ch)`;
      const y = isOpen ? "bottom" : "top";
      const height = isOpen || isClose ? "50%" : "100%";
      if (!active) layers.push(`${guide} ${x} ${y} / 1px ${height} no-repeat`);
      layers.push(
        `linear-gradient(color-mix(in srgb, ${pair.color} 12%, transparent),color-mix(in srgb, ${pair.color} 12%, transparent)) ${x} top / 1ch 100% no-repeat`,
      );
      rows.set(number, layers);
    }
  }
  for (const [number, backgrounds] of rows) {
    marks.push(
      Decoration.line({
        attributes: { "data-scopefold-guides": "", style: `background:${backgrounds.join(",")}` },
      }).range(state.doc.line(number).from),
    );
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
    return { parser, model, hovered, decorations: decorate(transaction.state, model, hovered) };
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

export const scopefoldEditorExtensions = [
  codeFolding({ placeholderDOM: foldPlaceholder }),
  sourceField,
  editorGuide((view) => {
    const { hovered, model } = view.state.field(sourceField);
    const guide = model.scopes.find(({ pair }) => pair.multiline && pair.open.start === hovered);
    if (guide && !findFold(view.state, guide.pair.open.end, guide.pair.close.start)) return guide;
  }),
  foldGutter({
    markerDOM(open) {
      const marker = document.createElement("span");
      marker.className = "scopefold-editor-chevron";
      marker.dataset.foldState = open ? "expanded" : "collapsed";
      marker.title = open ? "Fold line" : "Unfold line";

      const namespace = "http://www.w3.org/2000/svg";
      const icon = document.createElementNS(namespace, "svg");
      icon.setAttribute("viewBox", "0 0 12 12");
      icon.setAttribute("aria-hidden", "true");
      const path = document.createElementNS(namespace, "path");
      path.setAttribute("d", open ? "M2 4 L6 8 L10 4" : "M4 2 L8 6 L4 10");
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "currentColor");
      path.setAttribute("stroke-width", "1.5");
      path.setAttribute("stroke-linecap", "round");
      path.setAttribute("stroke-linejoin", "round");
      icon.append(path);
      marker.append(icon);
      return marker;
    },
    foldingChanged: (update) =>
      update.transactions.some((transaction) =>
        transaction.effects.some((effect) => effect.is(setScopefoldParser)),
      ),
  }),
  foldService.of((state, lineStart) => {
    const line = state.doc.lineAt(lineStart);
    const candidates = state
      .field(sourceField)
      .model.scopes.filter(
        ({ pair, first }) =>
          first === line.number && pair.multiline && pair.close.start > pair.open.end,
      );
    const largest = candidates.reduce<Scope | undefined>(
      (current, candidate) =>
        !current || candidate.pair.close.start > current.pair.close.start ? candidate : current,
      undefined,
    );
    return largest ? { from: largest.pair.open.end, to: largest.pair.close.start } : null;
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
      const at = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
      const active = view.state
        .field(sourceField)
        .model.scopes.filter(
          ({ pair }) => pair.multiline && pair.open.start <= at && pair.close.end >= at,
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
