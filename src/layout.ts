import { isDescendant, type BracketPair } from "./model";

interface PositionedGlyph {
  path: string;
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
  folded: boolean;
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

function measureGlyph(glyph: HTMLElement, origin: DOMRect): PositionedGlyph | undefined {
  const row = glyph.closest<HTMLElement>("[data-bracket-row]");
  if (!row) return;
  const rect = glyph.getBoundingClientRect();
  const top = rect.top - origin.top + 1;
  const bottom = rect.bottom - origin.top - 1;
  const left = rect.left - origin.left + 1.8;
  const right = rect.right - origin.left - 1.8;
  const middle = (top + bottom) / 2;
  const char = glyph.textContent;
  const join = char === "(" || char === "{" ? right : left;
  const path = char === "[" ? `M ${right} ${top} H ${left} V ${bottom} H ${right}`
    : char === "]" ? `M ${left} ${top} H ${right} V ${bottom} H ${left}`
    : char === "(" ? `M ${right} ${top} Q ${2 * left - right} ${middle} ${right} ${bottom}`
    : char === ")" ? `M ${left} ${top} Q ${2 * right - left} ${middle} ${left} ${bottom}`
    : char === "{" ? `M ${right} ${top} Q ${left} ${top} ${left + 1} ${middle - 2} L ${left - 1} ${middle} L ${left + 1} ${middle + 2} Q ${left} ${bottom} ${right} ${bottom}`
    : `M ${left} ${top} Q ${right} ${top} ${right - 1} ${middle - 2} L ${right + 1} ${middle} L ${right - 1} ${middle + 2} Q ${right} ${bottom} ${left} ${bottom}`;
  return { path, join, edge: right, bottom, row };
}

export function bracketLayout(container: HTMLElement, pairs: readonly BracketPair[]) {
  const origin = container.getBoundingClientRect();
  const byId = new Map(pairs.map(pair => [pair.open.start, pair]));
  const glyphs = new Map<number, { open?: HTMLElement; close?: HTMLElement }>();
  for (const element of container.querySelectorAll<HTMLElement>("[data-bracket-glyph]")) {
    const id = Number(element.dataset.pair);
    const entry = glyphs.get(id) ?? {};
    if (element.dataset.bracketGlyph === "open") entry.open = element;
    else entry.close = element;
    glyphs.set(id, entry);
  }
  const positioned: PositionedPair[] = [];
  for (const button of container.querySelectorAll<HTMLButtonElement>(".bracket-fold")) {
    const id = Number(button.dataset.pair);
    const pair = byId.get(id);
    const entry = glyphs.get(id);
    if (!pair || !entry?.open || !entry.close) continue;
    const open = measureGlyph(entry.open, origin);
    const close = measureGlyph(entry.close, origin);
    if (!open || !close) continue;
    const rect = button.getBoundingClientRect();
    const indent = Number(button.dataset.indent);
    const cells = entry.open.getBoundingClientRect().width;
    const rail = rect.left + rect.width / 2 - origin.left;
    positioned.push({
      pair, open, close, rail,
      width: cells * (indent === 0 ? 5.4 : 4),
      folded: button.getAttribute("aria-expanded") === "false",
      startsLine: button.dataset.startsLine === "true",
    });
  }

  const bands: Band[] = [];
  if (positioned.length) {
    const rows = [...container.querySelectorAll<HTMLElement>("[data-bracket-row]")];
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
      const cuts = [...new Set([top, bottom, ...live.filter(entry => entry.close.row === row && !entry.folded)
        .map(entry => Math.max(top, Math.min(bottom, entry.close.bottom)))])].sort((a, b) => a - b);
      for (let index = 1; index < cuts.length; index++) {
        const from = cuts[index - 1]!;
        const to = cuts[index]!;
        const layers = live.filter(entry => (entry.open.row !== row || entry.startsLine || entry.folded) &&
          (entry.close.row !== row || entry.folded || from < entry.close.bottom));
        const closing = live.findLast(entry => entry.close.row === row);
        const opening = live.findLast(entry => entry.open.row === row && entry.startsLine);
        layers.forEach((entry, layer) => {
          const next = layers[layer + 1];
          let right = next?.rail ?? entry.rail + entry.width;
          if (!next && closing) {
            right = closing.folded || from < closing.close.bottom ? closing.close.edge : closing.rail;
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
  return { positioned, bands };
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
  for (const { pair, open, close, rail, folded } of layout.positioned) {
    const active = pair.open.start === id;
    const top = open.bottom;
    const bottom = close.bottom;
    if (!folded && bottom > top) {
      const child = parent && isDescendant(parent, pair);
      const radius = Math.min(2, (bottom - top) / 4);
      const start = Math.min(top + 3, bottom);
      const phase = (3.88 - (bottom - start) % 3.88) % 3.88;
      const path = active
        ? `M ${open.join} ${top} H ${rail + radius} Q ${rail} ${top} ${rail} ${top + radius} V ${bottom - radius} Q ${rail} ${bottom} ${rail + radius} ${bottom} H ${close.join}`
        : `M ${rail} ${start} V ${bottom}`;
      paths.push(shape("path", {
        d: path, stroke: pair.color, class: active ? "bracket-connected" : child ? "bracket-child" : "bracket-idle",
        "data-bracket-guide": pair.open.start,
        ...(!active && !child ? { "stroke-dashoffset": phase } : {}),
      }) as SVGPathElement);
    }
    for (const end of [open, close]) {
      paths.push(shape("path", {
        d: end.path, stroke: pair.color, class: active && folded ? "bracket-inline-active" : "bracket-glyph-stroke",
      }) as SVGPathElement);
    }
  }
  layer.replaceChildren(...paths);
}

export function scopeAt(event: PointerEvent, container: HTMLElement, layout: BracketLayout) {
  const element = event.target instanceof Element ? event.target : null;
  const explicit = element?.closest<HTMLElement>("[data-pair]");
  if (explicit?.dataset.pair !== undefined) return Number(explicit.dataset.pair);
  const rect = container.getBoundingClientRect();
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
