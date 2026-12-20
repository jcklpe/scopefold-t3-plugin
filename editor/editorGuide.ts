import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";

import { createGlyphMeasurer } from "./glyphMetrics";
import type { BracketPair, CodeRange } from "./model";

type Guide = { pair: BracketPair; rail: number };
type Join = { x: number; y: number; bridge: number; width: number };
const svg = "http://www.w3.org/2000/svg";

export function editorGuide(activeGuide: (view: EditorView) => Guide | undefined) {
  return ViewPlugin.fromClass(
    class {
      private readonly layer: SVGSVGElement;
      private readonly stroke: SVGPathElement;
      private readonly measureGlyph = createGlyphMeasurer();

      constructor(private readonly view: EditorView) {
        const document = view.dom.ownerDocument;
        this.layer = document.createElementNS(svg, "svg");
        this.layer.classList.add("scopefold-editor-guide-layer");
        this.layer.setAttribute("aria-hidden", "true");
        this.stroke = document.createElementNS(svg, "path");
        this.stroke.setAttribute("data-scopefold-active-guide", "");
        this.stroke.setAttribute("fill", "none");
        this.stroke.setAttribute("stroke-linejoin", "round");
        this.stroke.setAttribute("stroke-linecap", "round");
        this.layer.append(this.stroke);
        view.dom.append(this.layer);
        view.scrollDOM.addEventListener("scroll", this.measure, { passive: true });
        document.fonts?.addEventListener("loadingdone", this.measure);
        this.measure();
      }

      update(update: ViewUpdate) {
        if (
          update.geometryChanged ||
          update.viewportChanged ||
          activeGuide(update.view) ||
          this.stroke.hasAttribute("d")
        ) {
          this.measure();
        }
      }

      destroy() {
        this.view.scrollDOM.removeEventListener("scroll", this.measure);
        this.view.dom.ownerDocument.fonts?.removeEventListener("loadingdone", this.measure);
        this.layer.remove();
      }

      private endpoint(
        pair: BracketPair,
        range: CodeRange,
        side: "open" | "close",
        origin: DOMRect,
      ): Join | undefined {
        const text = this.view.state.sliceDoc(range.start, range.end);
        const glyphIndex = text.search(/[()[\]{}]/);
        if (glyphIndex < 0) return;
        const position = range.start + glyphIndex;
        const coords = this.view.coordsAtPos(position, 1);
        const element = this.view.contentDOM.querySelector<HTMLElement>(
          `[data-scopefold-edge="${pair.open.start}:${side}"]`,
        );
        if (!coords || !element) return;
        const ink = this.measureGlyph(text[glyphIndex]!, getComputedStyle(element));
        const baseline = coords.top + (ink?.fontAscent ?? (coords.bottom - coords.top) * 0.8);
        const y = baseline + (ink?.y ?? 1) - origin.top;
        const line = this.view.state.doc.lineAt(position);
        const prefix = this.view.state.sliceDoc(line.from, range.start);
        // Pass beneath any code before the bracket, then meet the glyph at its lower stroke.
        const bridge = prefix.trim() ? Math.max(y, coords.bottom - origin.top) : y;
        return {
          x: coords.left - origin.left + (ink?.x ?? 1),
          y,
          bridge,
          width: ink?.strokeWidth ?? 1,
        };
      }

      private measure = () => {
        this.view.requestMeasure({
          key: this,
          read: () => {
            const guide = activeGuide(this.view);
            if (!guide) return;
            const { pair, rail } = guide;
            const origin = this.view.dom.getBoundingClientRect();
            const viewport = this.view.scrollDOM.getBoundingClientRect();
            const x =
              this.view.contentDOM.getBoundingClientRect().left -
              origin.left +
              4 +
              rail * this.view.defaultCharacterWidth;
            const first = pair.suite ? undefined : this.endpoint(pair, pair.open, "open", origin);
            const last = pair.suite ? undefined : this.endpoint(pair, pair.close, "close", origin);
            const top =
              first?.bridge ??
              (this.view.coordsAtPos(pair.open.end, -1)?.bottom ?? viewport.top) - origin.top;
            const bottom =
              last?.bridge ??
              (this.view.coordsAtPos(pair.close.start, -1)?.bottom ?? viewport.bottom) - origin.top;
            if (bottom <= top) return;
            return {
              d:
                (first ? `M ${first.x} ${first.y} V ${top} H ${x}` : `M ${x} ${top}`) +
                ` V ${bottom}` +
                (last ? ` H ${last.x} V ${last.y}` : ""),
              color: pair.color,
              width:
                first && last ? (first.width + last.width) / 2 : (first?.width ?? last?.width ?? 1),
              clip: `inset(${viewport.top - origin.top}px ${origin.right - viewport.right}px ${origin.bottom - viewport.bottom}px ${Math.max(0, this.view.contentDOM.getBoundingClientRect().left - origin.left)}px)`,
            };
          },
          write: (guide) => {
            if (!guide) {
              this.stroke.removeAttribute("d");
              return;
            }
            this.layer.style.clipPath = guide.clip;
            this.stroke.setAttribute("d", guide.d);
            this.stroke.setAttribute("stroke", guide.color);
            this.stroke.setAttribute("stroke-width", String(guide.width));
          },
        });
      };
    },
  );
}
