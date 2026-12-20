import type { BracketPair, CodeToken } from "./model";

const headers = /^(?:async\s+(?=def\b|for\b|with\b))?(?:def|class|if|elif|else|for|while|try|except|finally|with|match|case)\b/;

function indentColumns(text: string, tabSize: number) {
  let width = 0;
  for (const char of text) width += char === "\t" ? tabSize - width % tabSize : 1;
  return width;
}

function tripleStringEnd(source: string, start: number, quote: string) {
  for (let index = start; index < source.length; index++) {
    if (source[index] === "\\") index++;
    else if (source.startsWith(quote, index)) return index + quote.length;
  }
  return source.length;
}

export function pythonSuites(
  code: string,
  tokens: readonly CodeToken[],
  pairs: readonly BracketPair[],
  colors: readonly string[],
): BracketPair[] {
  const mask: string[] = [];
  const continuations = pairs.filter(pair => pair.multiline).map(pair => ({ start: pair.open.start, end: pair.close.end }));
  let last = 0;
  let tripleEnd = 0;
  for (const token of tokens) {
    if (token.type !== 1 && token.type !== 2) continue;
    const text = code.slice(token.start, token.end);
    mask.push(code.slice(last, token.start), text.replace(/[^ \t\n]/g, token.type === 1 ? " " : "~"));
    last = token.end;
    if (token.type !== 2 || token.start < tripleEnd) continue;
    const opener = /^(?:[rufbt]{0,2})("""|''')/i.exec(text);
    if (opener?.[1]) {
      tripleEnd = tripleStringEnd(code, token.start + opener[0].length, opener[1]);
      continuations.push({ start: token.start, end: tripleEnd });
    }
  }
  const masked = mask.join("") + code.slice(last);
  continuations.sort((a, b) => a.start - b.start);

  const statements: { indent: number; visualIndent: number; lastRow: number; end: number; colon: number | null }[] = [];
  let offset = 0;
  let spanIndex = 0;
  let continueThrough = -1;
  let header: { indent: number; visualIndent: number; eligible: boolean } | undefined;
  for (const line of masked.split("\n")) {
    const start = offset;
    const end = start + line.length;
    offset = end + 1;
    while (continuations[spanIndex] && continuations[spanIndex]!.start < end) {
      continueThrough = Math.max(continueThrough, continuations[spanIndex++]!.end);
    }
    const text = line.trimEnd();
    if (!header && !text) continue;
    if (!header) {
      const indent = text.match(/^[ \t]*/)?.[0] ?? "";
      header = { indent: indentColumns(indent, 8), visualIndent: indentColumns(indent, 4), eligible: headers.test(text.trimStart()) };
    }
    if (end < continueThrough || text.endsWith("\\")) continue;
    const colon = header.eligible && text.endsWith(":") ? start + text.length - 1 : null;
    statements.push({ indent: header.indent, visualIndent: header.visualIndent, lastRow: start, end, colon });
    header = undefined;
  }

  const suites: BracketPair[] = [];
  for (const [index, statement] of statements.entries()) {
    const body = statements[index + 1];
    if (statement.colon === null || !body || body.indent <= statement.indent) continue;
    let next = index + 2;
    while (statements[next] && statements[next]!.indent > statement.indent) next++;
    const tail = statements[next - 1]!;
    let lastRow = tail.lastRow;
    let end = tail.end;
    for (let start = tail.end + 1; start < code.length;) {
      const newline = code.indexOf("\n", start);
      const lineEnd = newline === -1 ? code.length : newline;
      const line = code.slice(start, lineEnd);
      const text = line.trimStart();
      if (text) {
        if (!text.startsWith("#") || indentColumns(line.slice(0, line.length - text.length), 8) <= statement.indent) break;
        lastRow = start;
        end = lineEnd;
      }
      start = lineEnd + 1;
    }
    const depth = suites.filter(suite => suite.close.end >= statement.end).length;
    suites.push({
      open: { start: statement.colon, end: statement.end },
      close: { start: end, end },
      depth,
      multiline: true,
      color: colors[depth % colors.length] ?? "currentColor",
      suite: { headerIndent: statement.visualIndent, bodyIndent: body.visualIndent, lastRow },
    });
  }
  return suites;
}
