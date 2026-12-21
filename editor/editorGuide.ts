import { foldEffect, foldedRanges, unfoldEffect } from "@codemirror/language";
import { countColumn, type EditorState } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";

import { createGlyphMeasurer } from "./glyphMetrics";
import { isDescendant, type BracketPair, type CodeRange } from "./model";

export type EditorScope = { pair: BracketPair; first: number; last: number; indent: number };
type GuideState = { hovered: number | null; model: { scopes: readonly EditorScope[] } };
type Join = { x: number; y: number; bridge: number; width: number };
type Row = { number: number; left: number; top: number; bottom: number };
type Band = { pair: BracketPair; x: number; y: number; width: number; height: number };
type Guide = { pair: BracketPair; d: string; width: number; kind: "connected" | "child" | "idle" };
const svg = "http://www.w3.org/2000/svg";

function shape(document: Document, tag: "rect" | "path", values: Record<string, string | number>) {
  const node = document.createElementNS(svg, tag);
  for (const [key, value] of Object.entries(values)) node.setAttribute(key, String(value));
  return node;
}

function measureRows(view: EditorView, origin: DOMRect, viewport: DOMRect) {
  const cell = view.defaultCharacterWidth;
  const rows: Row[] = [];
  for (const element of view.contentDOM.querySelectorAll<HTMLElement>(":scope > .cm-line")) {
    const rect = element.getBoundingClientRect();
    if (rect.bottom <= viewport.top || rect.top >= viewport.bottom) continue;
    const line = view.state.doc.lineAt(view.posAtDOM(element));
    const spaces = line.text.match(/^[\t ]*/)?.[0] ?? "";
    const padding = Number.parseFloat(getComputedStyle(element).paddingInlineStart);
    const left = spaces.length === line.length
      ? Infinity
      : rect.left - origin.left + padding + countColumn(spaces, view.state.tabSize) * cell;
    rows.push({ number: line.number, left, top: rect.top - origin.top, bottom: rect.bottom - origin.top });
  }
  return rows;
}

export function editorGuide(getState: (state: EditorState) => GuideState) {
  return ViewPlugin.fromClass(
    class {
      private readonly layer: SVGSVGElement;
      private readonly measureGlyph = createGlyphMeasurer();
      private bands: Band[] = [];
      private foldFrame = 0;

      constructor(private readonly view: EditorView) {
        const document = view.dom.ownerDocument;
        this.layer = document.createElementNS(svg, "svg");
        this.layer.classList.add("scopefold-editor-guide-layer");
        this.layer.setAttribute("aria-hidden", "true");
        view.dom.append(this.layer);
        view.scrollDOM.addEventListener("scroll", this.measure, { passive: true });
        document.fonts?.addEventListener("loadingdone", this.measure);
        this.measure();
      }

      update(update: ViewUpdate) {
        if (
          update.geometryChanged ||
          update.viewportChanged ||
          getState(update.state) !== getState(update.startState)
        ) this.measure();
        if (update.transactions.some((transaction) =>
          transaction.effects.some((effect) => effect.is(foldEffect) || effect.is(unfoldEffect))
        )) this.followFold();
      }

      destroy() {
        this.view.scrollDOM.removeEventListener("scroll", this.measure);
        this.view.dom.ownerDocument.fonts?.removeEventListener("loadingdone", this.measure);
        this.view.dom.ownerDocument.defaultView?.cancelAnimationFrame(this.foldFrame);
        this.layer.remove();
      }

      scopeAt(clientX: number, clientY: number) {
        const rect = this.layer.getBoundingClientRect();
        const x = clientX - rect.left;
        const y = clientY - rect.top;
        return this.bands.find((band) =>
          band.x <= x && x < band.x + band.width && band.y <= y && y < band.y + band.height
        )?.pair.open.start;
      }

      private endpoint(
        range: CodeRange,
        origin: DOMRect,
        element?: HTMLElement,
      ): Join | undefined {
        const text = this.view.state.sliceDoc(range.start, range.end);
        const glyphIndex = text.search(/[()[\]{}]/);
        if (!element || glyphIndex < 0) return;
        const position = range.start + glyphIndex;
        const coords = this.view.coordsAtPos(position, 1);
        if (!coords) return;
        const ink = this.measureGlyph(text[glyphIndex]!, getComputedStyle(element));
        const baseline = coords.top + (ink?.fontAscent ?? (coords.bottom - coords.top) * 0.8);
        const y = baseline + (ink?.y ?? 1) - origin.top;
        const line = this.view.state.doc.lineAt(position);
        const prefix = this.view.state.sliceDoc(line.from, range.start);
        // Route beneath any text before the bracket, then meet its lower stroke.
        const bridge = prefix.trim() ? Math.max(y, coords.bottom - origin.top) : y;
        return { x: coords.left - origin.left + (ink?.x ?? 1), y, bridge, width: ink?.strokeWidth ?? 1 };
      }

      private readLayout() {
        const { view } = this;
        const { state } = view;
        const { model, hovered } = getState(state);
        const origin = view.dom.getBoundingClientRect();
        const viewport = view.scrollDOM.getBoundingClientRect();
        const rows = measureRows(view, origin, viewport);
        const cell = view.defaultCharacterWidth;
        const contentLeft = view.contentDOM.getBoundingClientRect().left - origin.left;
        const gutter = view.scrollDOM.querySelector(".cm-gutters-before")?.getBoundingClientRect();
        const parent = model.scopes.find(({ pair }) => pair.open.start === hovered)?.pair;
        const controls = new Map(Array.from(
          view.contentDOM.querySelectorAll<HTMLElement>(".scopefold-editor-chevron"),
          (element) => [Number(element.dataset.scopefoldPair), element.getBoundingClientRect()],
        ));
        const glyphs = new Map(Array.from(
          view.contentDOM.querySelectorAll<HTMLElement>("[data-scopefold-edge]"),
          (element) => [element.dataset.scopefoldEdge, element],
        ));
        const bands: Band[] = [];
        const guides: Guide[] = [];
        const visible = model.scopes.flatMap(({ pair, first, last, indent }) => {
          if (!pair.multiline || !rows.length || last < rows[0]!.number || first > rows.at(-1)!.number) return [];
          let hidden = false;
          let folded = false;
          foldedRanges(state).between(pair.open.start, pair.open.end, (from, to) => {
            hidden ||= from <= pair.open.start && pair.open.start < to;
            folded ||= from === pair.open.end && to === pair.close.start;
          });
          if (hidden) return [];
          const control = controls.get(pair.open.start);
          const x = control
            ? control.left + control.width / 2 - origin.left
            : contentLeft + (indent + 0.85) * cell;
          const open = glyphs.get(`${pair.open.start}:open`);
          const close = glyphs.get(`${pair.open.start}:close`);
          const opener = this.endpoint(pair.open, origin, open);
          const closer = this.endpoint(pair.close, origin, close);
          const line = state.doc.line(first);
          const startsWithBracket = !pair.suite && !state.sliceDoc(line.from, pair.open.start).trim();
          if (!folded) {
            const suiteHeader = pair.suite && first >= rows[0]!.number
              ? view.coordsAtPos(pair.open.end, -1)
              : null;
            const top = opener?.bridge ?? (suiteHeader?.bottom ?? viewport.top) - origin.top;
            const lastRow = rows.find((row) => row.number === last);
            const bottom = closer?.bridge ?? lastRow?.bottom ?? viewport.bottom - origin.top;
            if (bottom > top) {
              const active = pair === parent;
              let d = `M ${x} ${Math.min(top + 3, bottom)} V ${bottom}`;
              if (active) {
                d = opener
                  ? `M ${opener.x} ${opener.y} V ${top} H ${x}`
                  : suiteHeader
                    ? `M ${suiteHeader.right - origin.left} ${top} H ${x}`
                    : `M ${x} ${top}`;
                d += ` V ${bottom}`;
                if (closer) d += ` H ${closer.x} V ${closer.y}`;
              }
              guides.push({
                pair, d,
                width: active ? opener?.width ?? closer?.width ?? 1.5 : 1.15,
                kind: active ? "connected" : parent && isDescendant(parent, pair) ? "child" : "idle",
              });
            }
          }
          return [{
            pair, first, last: folded ? first : last, folded, x, startsWithBracket,
            open, close, closer,
            width: cell * (pair.suite ? Math.max(1, pair.suite.bodyIndent - pair.suite.headerIndent) : indent === 0 ? 5.4 : 4),
          }];
        }).sort((a, b) => a.x - b.x);
        for (const row of rows) {
          const layers = visible.filter((scope) => scope.first <= row.number && row.number <= scope.last &&
            (scope.first !== row.number || scope.startsWithBracket || scope.folded));
          layers.forEach((scope, index) => {
            const next = layers[index + 1];
            let edge = row.left;
            let bottom = row.bottom;
            if (!scope.folded && row.number === scope.last && scope.close) {
              const closing = scope.close.getBoundingClientRect();
              if (closing.left - origin.left <= row.left + 0.5) edge = closing.right - origin.left;
              bottom = Math.min(bottom, scope.closer?.y ?? bottom);
            } else if (row.number === scope.first && scope.startsWithBracket && scope.open) {
              edge = scope.open.getBoundingClientRect().right - origin.left;
            }
            const right = Math.min(next?.x ?? scope.x + scope.width, edge);
            if (right > scope.x && bottom > row.top) {
              bands.push({ pair: scope.pair, x: scope.x, y: row.top, width: right - scope.x, height: bottom - row.top });
            }
          });
        }
        const clip = `inset(${viewport.top - origin.top}px ${origin.right - viewport.left - view.scrollDOM.clientWidth}px ${origin.bottom - viewport.bottom}px ${Math.max(0, (gutter?.right ?? viewport.left) - origin.left)}px)`;
        return { bands, guides, clip };
      }

      private followFold() {
        if (this.foldFrame) return;
        const window = this.view.dom.ownerDocument.defaultView;
        if (!window) return;
        this.foldFrame = window.requestAnimationFrame(() => {
          this.foldFrame = 0;
          // Flank moves the rendered rows with transforms, which do not trigger CodeMirror geometry updates.
          this.measure();
          const rows = this.view.contentDOM.querySelectorAll(".cm-line");
          if (Array.from(rows).some((row) =>
            row.getAnimations().some((animation) => animation.pending || animation.playState === "running")
          )) this.followFold();
        });
      }

      private measure = () => {
        this.view.requestMeasure({
          key: this,
          read: () => this.readLayout(),
          write: ({ bands, guides, clip }) => {
            const document = this.layer.ownerDocument;
            this.bands = bands;
            this.layer.style.clipPath = clip;
            this.layer.replaceChildren(
              ...bands.map(({ pair, x, y, width, height }) => shape(document, "rect", {
                x, y, width, height, fill: pair.color, "fill-opacity": 0.15,
                "data-scopefold-tint": pair.open.start,
              })),
              ...guides.map(({ pair, d, width, kind }) => shape(document, "path", {
                d, stroke: pair.color, "stroke-width": width, fill: "none",
                "stroke-linejoin": "round", "stroke-linecap": "round",
                "data-scopefold-guide": pair.open.start,
                ...(kind === "connected" ? { "data-scopefold-active-guide": "" }
                  : kind === "idle" ? { opacity: 0.56, "stroke-dasharray": "0.08 3.8" }
                  : { opacity: 0.4 }),
              })),
            );
          },
        });
      };
    },
  );
}
