import { use, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { createGlyphMeasurer } from "./glyphMetrics";
import { getBracketLanguage } from "./languages";
import { bracketLayout, paintGuides, paintTints, scopeAt, type BracketLayout } from "./layout";
import {
  matchBrackets, visibleRows, type BracketLanguage, type BracketPair, type CodeRange, type CodeToken,
} from "./model";
import "./BracketGuideBlock.css";

type Highlight = Awaited<ReturnType<BracketLanguage["load"]>>;
const loaders = new WeakMap<BracketLanguage, Map<string, Promise<Highlight | null>>>();
const MAX_SOURCE_LENGTH = 36_000;
const MAX_LINES = 650;

export function loadBracketLanguage(language: BracketLanguage, theme: string) {
  let themes = loaders.get(language);
  if (!themes) {
    themes = new Map();
    loaders.set(language, themes);
  }
  let ready = themes.get(theme);
  if (!ready) {
    ready = language.load(theme).catch((error: unknown) => {
      console.warn("Could not load bracket guide highlighting.", error);
      return null;
    });
    themes.set(theme, ready);
  }
  return ready;
}

interface Props {
  language: string;
  code: string;
  themeName: string;
  isStreaming: boolean;
  lineNumbers?: boolean;
  children: ReactNode;
}

export function canShowBracketGuides(language: string, code: string) {
  return getBracketLanguage(language) !== undefined && code.length <= MAX_SOURCE_LENGTH &&
    code.split(/\r\n|\r|\n/, MAX_LINES + 1).length <= MAX_LINES;
}

export function BracketGuideBlock({ language, code, themeName, isStreaming, lineNumbers = false, children }: Props) {
  const adapter = getBracketLanguage(language);
  if (!adapter || isStreaming || !canShowBracketGuides(language, code)) return children;
  return (
    <PreparedBracketBlock
      adapter={adapter}
      code={code.replace(/\r\n?/g, "\n")}
      themeName={themeName}
      lineNumbers={lineNumbers}
      fallback={children}
    />
  );
}

function PreparedBracketBlock({ adapter, code, themeName, lineNumbers, fallback }: {
  adapter: BracketLanguage;
  code: string;
  themeName: string;
  lineNumbers: boolean;
  fallback: ReactNode;
}) {
  const highlight = use(loadBracketLanguage(adapter, themeName));
  const model = useMemo(() => {
    if (!highlight) return null;
    try {
      const tokens = highlight(code);
      const pairs = matchBrackets(code, adapter.rules, adapter.ignore?.(code, tokens) ?? []);
      if (!pairs.length && !adapter.suites && !lineNumbers) return null;
      const styled = adapter.decorate?.(code, tokens, pairs) ?? [];
      const suites = adapter.suites?.(code, tokens, pairs) ?? [];
      return { pairs: [...pairs, ...suites].sort((a, b) => a.open.start - b.open.start), tokens, styled };
    } catch (error) {
      console.warn("Could not prepare bracket guides.", error);
      return null;
    }
  }, [adapter, code, highlight, lineNumbers]);
  if (!model) return fallback;
  return <BracketSource code={code} lineNumbers={lineNumbers} {...model} />;
}

interface Piece extends CodeRange {
  token?: CodeToken | undefined;
  pair?: BracketPair | undefined;
  side?: "open" | "close" | undefined;
}

function piecesFor(code: string, tokens: readonly CodeToken[], styled: readonly CodeToken[], pairs: readonly BracketPair[]) {
  const delimiters = pairs.filter(pair => !pair.suite).flatMap(pair => [
    { ...pair.open, pair, side: "open" as const },
    { ...pair.close, pair, side: "close" as const },
  ]).sort((a, b) => a.start - b.start);
  const boundaries = [...new Set([0, code.length, ...[tokens, styled, delimiters]
    .flatMap(items => items.flatMap(item => [item.start, item.end]))])]
    .filter(point => 0 <= point && point <= code.length)
    .sort((left, right) => left - right);
  const output: Piece[] = [];
  let tokenIndex = 0;
  let styleIndex = 0;
  let delimiterIndex = 0;
  for (let index = 1; index < boundaries.length; index++) {
    const start = boundaries[index - 1]!;
    const end = boundaries[index]!;
    while (tokens[tokenIndex] && tokens[tokenIndex]!.end <= start) tokenIndex++;
    while (styled[styleIndex] && styled[styleIndex]!.end <= start) styleIndex++;
    while (delimiters[delimiterIndex] && delimiters[delimiterIndex]!.end <= start) delimiterIndex++;
    const base = tokens[tokenIndex];
    const style = styled[styleIndex];
    const delimiter = delimiters[delimiterIndex];
    const token = base && base.start <= start ? base : undefined;
    const override = style && style.start <= start ? style : undefined;
    const bracket = delimiter && delimiter.start <= start ? delimiter : undefined;
    if (bracket) {
      if (start === bracket.start) output.push(bracket);
    } else {
      output.push({ start, end, token: override ? { ...override, fontStyle: token?.fontStyle } : token });
    }
  }
  return output;
}

function textStyle(token: CodeToken | undefined): CSSProperties | undefined {
  if (!token) return undefined;
  const style = token.fontStyle ?? 0;
  return {
    color: token.color,
    fontStyle: style > 0 && (style & 1) ? "italic" : undefined,
    fontWeight: style > 0 && (style & 2) ? "bold" : undefined,
    textDecoration: style > 0 && (style & 4) ? "underline" : undefined,
  };
}

function renderRange(code: string, pieces: readonly Piece[], range: CodeRange, folded: ReadonlySet<number>) {
  let low = 0;
  let high = pieces.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (pieces[mid]!.end <= range.start) low = mid + 1;
    else high = mid;
  }

  const output: ReactNode[] = [];
  for (let index = low; index < pieces.length && pieces[index]!.start < range.end; index++) {
    const piece = pieces[index]!;
    const start = Math.max(piece.start, range.start);
    const value = code.slice(start, Math.min(piece.end, range.end));
    if (!piece.pair) {
      output.push(piece.token ? <span key={start} style={textStyle(piece.token)}>{value}</span>
        : value);
      continue;
    }
    const pair = piece.pair;
    const glyphIndex = value.search(/[()[\]{}]/);
    output.push(
      <span
        key={start}
        data-pair={pair.open.start}
        data-fold-expand={folded.has(pair.open.start) ? pair.open.start : undefined}
        style={{ color: pair.color }}
      >
        {pair.multiline && glyphIndex >= 0 ? <>
          {value.slice(0, glyphIndex)}
          <span className="bracket-glyph" data-pair={pair.open.start} data-bracket-glyph={piece.side}>
            {value[glyphIndex]}<span className="bracket-baseline" aria-hidden="true" />
          </span>
          {value.slice(glyphIndex + 1)}
        </> : value}
      </span>,
    );
  }
  return output;
}

function selectedFoldSource(container: HTMLElement, code: string) {
  const selection = container.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return;
  const selected = selection.getRangeAt(0);
  if (!container.contains(selected.startContainer) || !container.contains(selected.endContainer)) return;

  let first: number | undefined;
  let last: number | undefined;
  let includesFold = false;
  for (const part of container.querySelectorAll<HTMLElement>("[data-bracket-copy-start]")) {
    if (!selected.intersectsNode(part)) continue;
    const contents = document.createRange();
    contents.selectNodeContents(part);
    const length = part.textContent?.length ?? 0;
    function offset(node: Node, index: number) {
      const side = contents.comparePoint(node, index);
      if (side < 0) return 0;
      if (side > 0) return length;
      const prefix = contents.cloneRange();
      prefix.setEnd(node, index);
      return prefix.toString().length;
    }

    const start = offset(selected.startContainer, selected.startOffset);
    const end = offset(selected.endContainer, selected.endOffset);
    if (start >= end) continue;
    const sourceStart = Number(part.dataset.bracketCopyStart);
    const foldEnd = part.dataset.bracketCopyFoldEnd;
    first ??= sourceStart + (foldEnd === undefined ? start : 0);
    last = foldEnd === undefined ? sourceStart + end : Number(foldEnd);
    includesFold ||= foldEnd !== undefined;
  }

  if (includesFold && first !== undefined && last !== undefined) return code.slice(first, last);
}

function indentation(prefix: string) {
  let column = 0;
  for (const character of prefix) column += character === "\t" ? 4 - column % 4 : 1;
  return column;
}

function animateFoldRows(source: HTMLElement, pair: BracketPair, unfolding: boolean) {
  const rows = Array.from(source.querySelectorAll<HTMLElement>("[data-bracket-row]"))
    .filter(row => Number(row.dataset.bracketRow) > pair.open.start && Number(row.dataset.bracketRow) <= pair.close.start)
    .map(row => ({ row, height: row.getBoundingClientRect().height }));

  const animations = rows.map(({ row, height }) => {
    row.dataset.foldRowMotion = "";
    if (!unfolding) row.inert = true;
    const hidden = { height: "0px", opacity: 0 };
    const visible = { height: `${height}px`, opacity: 1 };
    return row.animate(unfolding ? [hidden, visible] : [visible, hidden], {
      duration: 160,
      easing: "cubic-bezier(0.22, 0.68, 0.3, 1)",
      fill: "both",
    });
  });

  return {
    finished: Promise.allSettled(animations.map(animation => animation.finished)),
    cancel() {
      for (const animation of animations) animation.cancel();
      for (const { row } of rows) {
        delete row.dataset.foldRowMotion;
        row.inert = false;
      }
    },
  };
}

function BracketSource({ code, lineNumbers, pairs, tokens, styled }: {
  code: string;
  lineNumbers: boolean;
  pairs: readonly BracketPair[];
  tokens: readonly CodeToken[];
  styled: readonly CodeToken[];
}) {
  const [foldState, setFoldState] = useState<{ code: string; folded: ReadonlySet<number> }>(() =>
    ({ code, folded: new Set() }));
  const folded = useMemo(() => foldState.code === code ? foldState.folded : new Set<number>(), [code, foldState]);
  const rows = useMemo(() => visibleRows(code, pairs, folded), [code, pairs, folded]);
  const pieces = useMemo(() => piecesFor(code, tokens, styled, pairs), [code, tokens, styled, pairs]);
  const openings = useMemo(() => pairs.filter(pair => pair.multiline), [pairs]);
  const element = useRef<HTMLSpanElement>(null);
  const foldMotion = useRef<{
    pair: BracketPair;
    closing: boolean;
    cancel: () => void;
  } | null>(null);
  const pendingUnfold = useRef<BracketPair | null>(null);
  const tints = useRef<SVGSVGElement>(null);
  const guides = useRef<SVGSVGElement>(null);
  const layout = useRef<BracketLayout | null>(null);
  const hovered = useRef<number | null>(null);
  const focused = useRef<number | null>(null);

  const draw = () => {
    if (guides.current && layout.current) {
      paintGuides(guides.current, layout.current, hovered.current ?? focused.current);
    }
  };

  useLayoutEffect(() => {
    const node = element.current;
    if (!node) return;
    let disposed = false;
    let measureInk = createGlyphMeasurer();
    const measure = () => {
      if (disposed || !tints.current) return;
      const nextLayout = bracketLayout(node, tints.current, pairs, measureInk);
      layout.current = nextLayout;
      paintTints(tints.current, nextLayout);
      draw();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    for (const placeholder of node.querySelectorAll(".bracket-fold-placeholder")) observer.observe(placeholder);
    const root = document.documentElement;
    const fontSettings = () => [root.style.getPropertyValue("--font-mono"), root.style.getPropertyValue("--font-size-code"), root.dataset.themeId].join("|");
    let settings = fontSettings();
    const appearance = new MutationObserver(() => {
      const next = fontSettings();
      if (next === settings) return;
      settings = next;
      measure();
    });
    appearance.observe(root, { attributes: true, attributeFilter: ["style", "data-theme-id"] });
    const fontsReady = () => {
      if (disposed) return;
      measureInk = createGlyphMeasurer();
      measure();
    };
    document.fonts.addEventListener("loadingdone", fontsReady);
    void document.fonts.ready.then(fontsReady);
    measure();
    return () => {
      disposed = true;
      observer.disconnect();
      appearance.disconnect();
      document.fonts.removeEventListener("loadingdone", fontsReady);
    };
  }, [pairs, rows]);

  useLayoutEffect(() => {
    const pair = pendingUnfold.current;
    pendingUnfold.current = null;
    if (pair && element.current) {
      const motion = animateFoldRows(element.current, pair, true);
      foldMotion.current = { pair, closing: false, cancel: motion.cancel };
      void motion.finished.then(() => {
        if (foldMotion.current?.cancel !== motion.cancel) return;
        foldMotion.current = null;
        motion.cancel();
      });
    }
    return () => {
      foldMotion.current?.cancel();
      foldMotion.current = null;
    };
  }, [rows]);

  useLayoutEffect(() => {
    const node = element.current;
    if (!node || folded.size === 0) return;
    const doc = node.ownerDocument;
    function copy(event: ClipboardEvent) {
      if (!node || event.defaultPrevented || !event.clipboardData) return;
      const text = selectedFoldSource(node, code);
      if (text === undefined) return;
      event.clipboardData.setData("text/plain", text);
      event.preventDefault();
    }
    doc.addEventListener("copy", copy, true);
    return () => doc.removeEventListener("copy", copy, true);
  }, [code, folded]);

  function toggle(pair: BracketPair) {
    const previous = foldMotion.current;
    previous?.cancel();
    foldMotion.current = null;
    if (previous?.closing && previous.pair === pair) return;

    const source = element.current;
    const motionAllowed = source && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const unfolding = folded.has(pair.open.start);
    const updated = new Set(folded);
    if (unfolding) updated.delete(pair.open.start);
    else updated.add(pair.open.start);
    const commit = () => setFoldState({ code, folded: updated });

    if (!motionAllowed || unfolding) {
      if (motionAllowed) pendingUnfold.current = pair;
      commit();
      return;
    }

    const motion = animateFoldRows(source, pair, false);
    foldMotion.current = { pair, closing: true, cancel: motion.cancel };
    void motion.finished.then(() => {
      if (foldMotion.current?.cancel === motion.cancel) commit();
    });
  }

  return (
    <div
      className="chat-markdown-shiki bracket-guide-block"
      style={lineNumbers ? { "--bracket-number-width": `${String(code.split("\n").length).length + 1.5}ch` } as CSSProperties : undefined}
    >
      <pre className="diffs" tabIndex={0}>
        <span
          className="bracket-source"
          ref={element}
          onPointerMove={event => {
            if (!layout.current || event.pointerType === "touch") return;
            const id = scopeAt(event.nativeEvent, layout.current);
            if (id === hovered.current) return;
            hovered.current = id;
            draw();
          }}
          onPointerLeave={() => { hovered.current = null; draw(); }}
          onClick={event => {
            if (!(event.target instanceof Element) || !event.currentTarget.ownerDocument.getSelection()?.isCollapsed) return;
            const target = event.target.closest<HTMLElement>("[data-fold-expand]");
            const pair = target && openings.find(item => item.open.start === Number(target.dataset.foldExpand));
            if (pair && folded.has(pair.open.start)) toggle(pair);
          }}
          onBlur={event => {
            if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
            focused.current = null;
            draw();
          }}
        >
          <svg className="bracket-layer" ref={tints} aria-hidden="true" />
          <code>
            {rows.map(row => {
              const controls = openings.filter(pair => row.parts.some(part =>
                !("fold" in part) && part.start <= pair.open.start && pair.open.start < part.end));
              return (
                <span data-bracket-row={row.key} data-bracket-number={lineNumbers ? row.line : undefined} key={row.key}>
                  {controls.map((pair, index) => {
                    const lineStart = code.lastIndexOf("\n", pair.open.start - 1) + 1;
                    const prefix = code.slice(lineStart, pair.open.start);
                    const indent = (pair.suite?.headerIndent ?? indentation(prefix.match(/^[ \t]*/)?.[0] ?? "")) + index * 3;
                    const label = pair.suite ? "suite" : code.slice(pair.open.start, pair.open.end);
                    const expanded = !folded.has(pair.open.start);
                    return (
                      <button
                        key={pair.open.start}
                        className="bracket-fold"
                        type="button"
                        aria-expanded={expanded}
                        aria-label={`${expanded ? "Fold" : "Expand"} ${label} on line ${row.line}`}
                        data-pair={pair.open.start}
                        data-indent={indent}
                        data-starts-line={prefix.trim().length === 0}
                        data-thread-find-ignore=""
                        style={{ "--bracket-indent": indent, "--bracket-color": pair.color } as CSSProperties}
                        onFocus={event => {
                          focused.current = event.currentTarget.matches(":focus-visible") ? pair.open.start : null;
                          draw();
                        }}
                        onClick={() => toggle(pair)}
                      />
                    );
                  })}
                  <span data-bracket-text="">
                    {row.parts.map(part => "fold" in part
                      ? <span
                          key={part.fold.open.end}
                          className="bracket-fold-placeholder"
                          data-pair={part.fold.open.start}
                          data-fold-expand={part.fold.open.start}
                          data-bracket-copy-start={part.fold.open.end}
                          data-bracket-copy-fold-end={part.fold.close.start}
                          data-thread-find-ignore=""
                          role="button"
                          tabIndex={0}
                          aria-expanded={false}
                          aria-label="Expand folded code"
                          onKeyDown={event => {
                            if (event.key !== "Enter" && event.key !== " ") return;
                            event.preventDefault();
                            event.currentTarget.closest("[data-bracket-row]")?.querySelector<HTMLButtonElement>(
                              `button[data-pair="${part.fold.open.start}"]`,
                            )?.focus({ preventScroll: true });
                            toggle(part.fold);
                          }}
                          style={{ "--bracket-color": part.fold.color } as CSSProperties}
                        >
                          <span className="bracket-ellipsis">…</span>
                        </span>
                      : <span key={part.start} data-bracket-copy-start={part.start}>{renderRange(code, pieces, part, folded)}</span>)}
                  </span>
                </span>
              );
            })}
            <span className="bracket-cell" aria-hidden="true" />
          </code>
          <svg className="bracket-layer bracket-lines" ref={guides} aria-hidden="true" />
        </span>
      </pre>
    </div>
  );
}
