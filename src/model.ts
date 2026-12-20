export interface BracketRule {
  open: string;
  close: string;
  colors: readonly string[];
}

export interface CodeRange {
  start: number;
  end: number;
}

export interface CodeToken extends CodeRange {
  color?: string | undefined;
  fontStyle?: number | undefined;
  type?: number | undefined;
  scopes?: readonly string[] | undefined;
}

export interface BracketPair {
  open: CodeRange;
  close: CodeRange;
  depth: number;
  multiline: boolean;
  color: string;
  suite?: { headerIndent: number; bodyIndent: number; lastRow: number } | undefined;
}

export interface BracketLanguage {
  rules: readonly BracketRule[];
  load(theme: string): Promise<(source: string) => readonly CodeToken[]>;
  ignore?(source: string, tokens: readonly CodeToken[]): readonly CodeRange[];
  suites?(source: string, tokens: readonly CodeToken[], pairs: readonly BracketPair[]): readonly BracketPair[];
  decorate?(source: string, tokens: readonly CodeToken[], pairs: readonly BracketPair[]): readonly CodeToken[];
}

export function matchBrackets(
  source: string,
  rules: readonly BracketRule[],
  ignored: readonly CodeRange[],
): BracketPair[] {
  const delimiters = rules.flatMap(rule => [
    { value: rule.open, rule, opening: true },
    { value: rule.close, rule, opening: false },
  ]).sort((left, right) => right.value.length - left.value.length);
  const byFirstCharacter = new Map<string, typeof delimiters>();
  for (const delimiter of delimiters) {
    const first = delimiter.value[0]!;
    const group = byFirstCharacter.get(first);
    if (group) group.push(delimiter);
    else byFirstCharacter.set(first, [delimiter]);
  }

  const stack: Array<{ start: number; end: number; rule: BracketRule }> = [];
  const pairs: BracketPair[] = [];
  let ignoreIndex = 0;
  for (let index = 0; index < source.length;) {
    while (ignored[ignoreIndex] && ignored[ignoreIndex]!.end <= index) ignoreIndex++;
    const excluded = ignored[ignoreIndex];
    if (excluded && excluded.start <= index) {
      index = excluded.end;
      continue;
    }
    const delimiter = byFirstCharacter.get(source[index]!)?.find(candidate =>
      source.startsWith(candidate.value, index) &&
      (!excluded || index + candidate.value.length <= excluded.start),
    );
    if (!delimiter) {
      index++;
      continue;
    }
    const end = index + delimiter.value.length;
    if (delimiter.opening) {
      stack.push({ start: index, end, rule: delimiter.rule });
    } else if (stack.at(-1)?.rule === delimiter.rule) {
      const opening = stack.pop()!;
      const depth = stack.length;
      const { colors } = opening.rule;
      pairs.push({
        open: { start: opening.start, end: opening.end },
        close: { start: index, end },
        depth,
        multiline: source.indexOf("\n", opening.end) >= 0 &&
          source.indexOf("\n", opening.end) < index,
        color: colors[depth % colors.length] ?? "currentColor",
      });
    } else {
      stack.length = 0;
    }
    index = end;
  }
  return pairs.sort((left, right) => left.open.start - right.open.start);
}

export interface VisibleRow {
  key: number;
  line: number;
  parts: Array<CodeRange | { fold: BracketPair }>;
}

export function visibleRows(source: string, pairs: readonly BracketPair[], folded: ReadonlySet<number>) {
  const rows: VisibleRow[] = [{ key: 0, line: 1, parts: [] }];
  const collapses = pairs.filter(pair => pair.multiline && folded.has(pair.open.start));
  let index = 0;
  let nextCollapse = 0;
  let line = 1;
  while (index < source.length) {
    const row = rows.at(-1)!;
    const collapse = collapses[nextCollapse];
    if (collapse?.open.end === index) {
      row.parts.push({ fold: collapse });
      for (let next = source.indexOf("\n", index); next !== -1 && next < collapse.close.start; next = source.indexOf("\n", next + 1)) line++;
      index = collapse.close.start;
      while (collapses[nextCollapse] && collapses[nextCollapse]!.open.end <= index) nextCollapse++;
      continue;
    }
    if (source[index] === "\n") {
      rows.push({ key: ++index, line: ++line, parts: [] });
      continue;
    }
    const newline = source.indexOf("\n", index);
    const end = Math.min(newline === -1 ? source.length : newline, collapse?.open.end ?? source.length);
    row.parts.push({ start: index, end });
    index = end;
  }
  return rows;
}

export function isDescendant(parent: BracketPair, child: BracketPair) {
  return parent.open.start < child.open.start && child.close.end <= parent.close.end;
}
