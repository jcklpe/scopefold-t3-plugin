import type { createGlyphMeasurer } from "./glyphMetrics";
import { isDescendant, type BracketPair } from "./model";

interface PositionedGlyph {
  element?: HTMLElement | undefined;
  strokeWidth: number;
  join: number;
  edge: number;
  bottom: number;
  row: HTMLElement;
}

interface PositionedPair {
  pair: BracketPair;
  open: PositionedGlyph;
  close: PositionedGlyph;
  rail: number;
  width: number;
  placeholder?: HTMLElement | undefined;
  startsLine: boolean;
}

interface Band {
  id: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const SVG = "http://www.w3.org/2000/svg";

function shape(tag: "rect" | "path", attributes: Record<string, string | number>) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}

function measureGlyph(glyph: HTMLElement, origin: DOMRect, measureInk: ReturnType<typeof createGlyphMeasurer>): PositionedGlyph | undefined {
  const row = glyph.closest<HTMLElement>("[data-bracket-row]");
  const baseline = glyph.lastElementChild?.getBoundingClientRect().top;
  if (!row || baseline === undefined) return;
  const rect = glyph.getBoundingClientRect();
  const ink = measureInk(glyph.textContent ?? "", getComputedStyle(glyph));
  return {
    element: glyph,
    join: rect.left - origin.left + (ink?.x ?? -1.5),
    edge: rect.left - origin.left + (ink?.right ?? rect.width),
    bottom: ink ? baseline - origin.top + ink.y : rect.bottom - origin.top - 1,
    strokeWidth: ink?.strokeWidth ?? 1,
    row,
  };
}

export function bracketLayout(
  container: HTMLElement,
  surface: SVGSVGElement,
  pairs: readonly BracketPair[],
  measureInk: ReturnType<typeof createGlyphMeasurer>,
) {
  const origin = surface.getBoundingClientRect();
  const byId = new Map(pairs.map(pair => [pair.open.start, pair]));
  const glyphs = new Map<number, { open?: HTMLElement; close?: HTMLElement }>();
  for (const element of container.querySelectorAll<HTMLElement>("[data-bracket-glyph]")) {
    const id = Number(element.dataset.pair);
    const entry = glyphs.get(id) ?? {};
    if (element.dataset.bracketGlyph === "open") entry.open = element;
    else entry.close = element;
    glyphs.set(id, entry);
  }
  const placeholders = new Map(Array.from(container.querySelectorAll<HTMLElement>(".bracket-fold-placeholder"),
    element => [Number(element.dataset.pair), element]));
  const rows = [...container.querySelectorAll<HTMLElement>("[data-bracket-row]")];
  const rowByOffset = new Map(rows.map(row => [Number(row.dataset.bracketRow), row]));
  const cell = container.querySelector(".bracket-cell")?.getBoundingClientRect().width ?? 0;
  const positioned: PositionedPair[] = [];
  for (const button of container.querySelectorAll<HTMLButtonElement>(".bracket-fold")) {
    const id = Number(button.dataset.pair);
    const pair = byId.get(id);
    if (!pair) continue;
    const placeholder = placeholders.get(id);
    const rect = button.getBoundingClientRect();
    const rail = rect.left + rect.width / 2 - origin.left;
    const indent = Number(button.dataset.indent);
    let width = cell * (indent === 0 ? 5.4 : 4);
    let open: PositionedGlyph | undefined;
    let close: PositionedGlyph | undefined;
    if (pair.suite) {
      const header = button.closest<HTMLElement>("[data-bracket-row]");
      const last = placeholder ? header : rowByOffset.get(pair.suite.lastRow);
      const text = header?.querySelector("[data-bracket-text]")?.getBoundingClientRect();
      if (!header || !last || !text) continue;
      width = cell * Math.max(1, pair.suite.bodyIndent - pair.suite.headerIndent);
      const edge = placeholder ? text.right - origin.left : rail + width;
      open = { row: header, join: text.right - origin.left, edge, strokeWidth: 1.5,
        bottom: text.bottom - origin.top };
      close = { row: last, join: rail, edge, strokeWidth: 1.5,
        bottom: last.getBoundingClientRect().bottom - origin.top };
    } else {
      const entry = glyphs.get(id);
      if (!entry?.open || !entry.close) continue;
      open = measureGlyph(entry.open, origin, measureInk);
      close = measureGlyph(entry.close, origin, measureInk);
      width = entry.open.getBoundingClientRect().width * (indent === 0 ? 5.4 : 4);
    }
    if (!open || !close) continue;
    positioned.push({
      pair, open, close, rail,
      width,
      placeholder,
      startsLine: button.dataset.startsLine === "true",
    });
  }

  const bands: Band[] = [];
  if (positioned.length) {
    const starts = new Map<HTMLElement, PositionedPair[]>();
    for (const entry of positioned) {
      const group = starts.get(entry.open.row);
      if (group) group.push(entry);
      else starts.set(entry.open.row, [entry]);
    }
    let live: PositionedPair[] = [];
    for (const row of rows) {
      live.push(...(starts.get(row) ?? []));
      live.sort((left, right) => left.rail - right.rail);
      const rect = row.getBoundingClientRect();
      const top = rect.top - origin.top;
      const bottom = rect.bottom - origin.top;
      const cuts = [...new Set([top, bottom, ...live.filter(entry => entry.close.row === row && !entry.placeholder)
        .map(entry => Math.max(top, Math.min(bottom, entry.close.bottom)))])].sort((a, b) => a - b);
      for (let index = 1; index < cuts.length; index++) {
        const from = cuts[index - 1]!;
        const to = cuts[index]!;
        const layers = live.filter(entry => (entry.open.row !== row || entry.startsLine || entry.placeholder) &&
          (entry.close.row !== row || entry.placeholder || from < entry.close.bottom));
        const closing = live.findLast(entry => entry.close.row === row);
        const opening = live.findLast(entry => entry.open.row === row && entry.startsLine);
        layers.forEach((entry, layer) => {
          const next = layers[layer + 1];
          let right = next?.rail ?? entry.rail + entry.width;
          if (!next && closing) {
            right = closing.placeholder || from < closing.close.bottom ? closing.close.edge : closing.rail;
          } else if (!next && opening) {
            right = opening.open.edge;
          }
          if (right > entry.rail && to > from) {
            bands.push({ id: entry.pair.open.start, left: entry.rail, right, top: from, bottom: to });
          }
        });
      }
      live = live.filter(entry => entry.close.row !== row);
    }
  }
  return { positioned, bands, surface };
}

export type BracketLayout = ReturnType<typeof bracketLayout>;

export function paintTints(layer: SVGSVGElement, layout: BracketLayout) {
  const colors = new Map(layout.positioned.map(entry => [entry.pair.open.start, entry.pair.color]));
  layer.replaceChildren(...layout.bands.map(band => shape("rect", {
    x: band.left, y: band.top, width: band.right - band.left, height: band.bottom - band.top,
    fill: colors.get(band.id) ?? "currentColor", "fill-opacity": 0.15,
  })));
}

export function paintGuides(layer: SVGSVGElement, layout: BracketLayout, id: number | null) {
  const parent = layout.positioned.find(entry => entry.pair.open.start === id)?.pair;
  const paths: SVGPathElement[] = [];
  for (const { pair, open, close, rail, placeholder } of layout.positioned) {
    const active = pair.open.start === id;
    placeholder?.toggleAttribute("data-active", active);
    open.element?.toggleAttribute("data-bracket-emphasized", active && Boolean(placeholder));
    close.element?.toggleAttribute("data-bracket-emphasized", active && Boolean(placeholder));
    const top = open.bottom;
    const bottom = close.bottom;
    if (!placeholder && bottom > top) {
      const child = parent && isDescendant(parent, pair);
      const radius = Math.min(2, (bottom - top) / 4);
      const start = Math.min(top + 3, bottom);
      const phase = (3.88 - (bottom - start) % 3.88) % 3.88;
      let path = `M ${rail} ${start} V ${bottom}`;
      if (active) {
        path = `M ${open.join} ${top} H ${rail + radius} Q ${rail} ${top} ${rail} ${top + radius}`;
        path += pair.suite ? ` V ${bottom}`
          : ` V ${bottom - radius} Q ${rail} ${bottom} ${rail + radius} ${bottom} H ${close.join}`;
      }
      paths.push(shape("path", {
        d: path, stroke: pair.color, class: active ? "bracket-connected" : child ? "bracket-child" : "bracket-idle",
        "data-scopefold-guide": pair.open.start,
        ...(active ? { style: `stroke-width: ${(open.strokeWidth + close.strokeWidth) / 2}px` } : {}),
        ...(!active && !child ? { "stroke-dashoffset": phase } : {}),
      }) as SVGPathElement);
    }
  }
  layer.replaceChildren(...paths);
}

export function scopeAt(event: PointerEvent, layout: BracketLayout) {
  const element = event.target instanceof Element ? event.target : null;
  const explicit = element?.closest<HTMLElement>("[data-pair]");
  if (explicit?.dataset.pair !== undefined) return Number(explicit.dataset.pair);
  const rect = layout.surface.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  const band = layout.bands.find(value => value.left <= x && x < value.right && value.top <= y && y < value.bottom);
  if (band) return band.id;
  const row = element?.closest<HTMLElement>("[data-bracket-row]");
  const text = row?.querySelector("[data-bracket-text]")?.getBoundingClientRect();
  if (!row || !text || event.clientX < text.left || event.clientX > text.right + 4) return null;
  return layout.positioned.findLast(entry =>
    (entry.open.row === row || Boolean(entry.open.row.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING)) &&
    (entry.close.row === row || Boolean(row.compareDocumentPosition(entry.close.row) & Node.DOCUMENT_POSITION_FOLLOWING)),
  )?.pair.open.start ?? null;
}
