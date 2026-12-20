import { useEffect, useState } from "react";

import { loadBracketLanguage } from "./BracketGuideBlock";
import { bracketPreviewLanguage } from "./BracketFilePreview";
import { getBracketLanguage } from "./languages";
import { matchBrackets } from "./model";

let nextEditorId = 0;

function textRange(row: HTMLElement, start: number, end: number): Range | undefined {
  const walker = row.ownerDocument.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  let offset = 0;
  let range: Range | undefined;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (!range && start < offset + length) {
      range = row.ownerDocument.createRange();
      range.setStart(node, start - offset);
    }
    if (range && end <= offset + length) {
      range.setEnd(node, end - offset);
      return range;
    }
    offset += length;
  }
}

export function useEditableBracketColors(path: string, initialContents: string, theme: string) {
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const [editorContents, setEditorContents] = useState<string | null>(null);
  const contents = editorContents ?? initialContents;
  useEffect(() => {
    const root = container?.shadowRoot;
    const language = bracketPreviewLanguage(path, contents);
    const adapter = language ? getBracketLanguage(language) : undefined;
    if (!root || !adapter || typeof Highlight === "undefined" || !CSS.highlights) return;

    let disposed = false;
    let observer: MutationObserver | undefined;
    let frame = 0;
    const names = new Map<string, string>();
    const style = root.ownerDocument.createElement("style");
    const prefix = `scopefold-editor-${++nextEditorId}`;

    void loadBracketLanguage(adapter, theme).then((tokenize) => {
      if (disposed || !tokenize) return;
      const source = contents.replace(/\r\n?/g, "\n");
      const tokens = tokenize(source);
      const pairs = matchBrackets(source, adapter.rules, adapter.ignore?.(source, tokens) ?? []);
      if (pairs.length === 0) return;

      const palette = new Set(pairs.map(({ color }) => color));
      const colors = new Map(Array.from(palette, (color) => [color, new Highlight()] as const));
      const marks = pairs.flatMap(({ open, close, color }) => [{ ...open, color }, { ...close, color }]);
      marks.sort((left, right) => left.start - right.start);
      const lines = source.split("\n");
      const byLine = new Map<number, Array<{ start: number; end: number; color: string }>>();
      let markIndex = 0;
      let offset = 0;
      for (const [index, line] of lines.entries()) {
        const end = offset + line.length;
        while (marks[markIndex] && marks[markIndex]!.start < end) {
          const mark = marks[markIndex++]!;
          const entries = byLine.get(index + 1) ?? [];
          entries.push({ start: mark.start - offset, end: mark.end - offset, color: mark.color });
          byLine.set(index + 1, entries);
        }
        offset = end + 1;
      }

      for (const [color, highlight] of colors) {
        const name = `${prefix}-${names.size}`;
        names.set(color, name);
        CSS.highlights.set(name, highlight);
      }
      style.textContent = Array.from(names, ([color, name]) => `::highlight(${name}) { color: ${color}; }`).join("\n");
      root.append(style);

      // Draw over Pierre's rendered text through browser ranges, leaving the editor's DOM, selection, and document intact.
      const paint = () => {
        for (const highlight of colors.values()) highlight.clear();
        for (const row of root.querySelectorAll<HTMLElement>("[data-code] [data-line]")) {
          const number = Number(row.dataset.line);
          const entries = byLine.get(number);
          if (!entries || row.textContent !== lines[number - 1]) continue;
          for (const { start, end, color } of entries) {
            const range = textRange(row, start, end);
            if (range) colors.get(color)?.add(range);
          }
        }
      };
      paint();
      observer = new MutationObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(paint);
      });
      observer.observe(root, { subtree: true, childList: true, characterData: true });
    }).catch((error: unknown) => console.warn("Could not highlight brackets in the editor.", error));

    return () => {
      disposed = true;
      observer?.disconnect();
      cancelAnimationFrame(frame);
      for (const name of names.values()) CSS.highlights.delete(name);
      style.remove();
    };
  }, [container, contents, path, theme]);

  return { setContainer, setEditorContents };
}
