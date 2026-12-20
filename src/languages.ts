import { getSyntaxHighlighterPromise } from "../../lib/syntaxHighlighting";
import type { BracketLanguage, CodeToken } from "./model";
import { pythonSuites } from "./pythonSuites";

const languages = new Map<string, BracketLanguage>();

export function registerBracketLanguage(name: string, language: BracketLanguage) {
  languages.set(name.toLowerCase(), language);
}

export function getBracketLanguage(name: string) {
  return languages.get(name.toLowerCase());
}

const jsonColors = ["#818bff", "#54c4df", "#48d8be", "#68da94", "#9cce65", "#d6c36e"];
const json: BracketLanguage = {
  rules: [
    { open: "{", close: "}", colors: jsonColors },
    { open: "[", close: "]", colors: jsonColors },
  ],
  load: loadTokens("json"),
  ignore(source) {
    return Array.from(source.matchAll(/"(?:\\[\s\S]|[^"\\])*"?|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g),
      match => ({ start: match.index, end: match.index + match[0].length }));
  },
};

registerBracketLanguage("json", json);
registerBracketLanguage("jsonc", json);

const python: BracketLanguage = {
  rules: [
    { open: "(", close: ")", colors: jsonColors },
    ...json.rules,
  ],
  load: loadTokens("python"),
  suites: (source, tokens, pairs) => pythonSuites(source, tokens, pairs, jsonColors),
  ignore(_source, tokens) {
    // Highlights uses the TextMate token types 1 for comments and 2 for strings.
    return tokens.filter(token => token.type === 1 || token.type === 2);
  },
};

registerBracketLanguage("python", python);
registerBracketLanguage("py", python);

function loadTokens(language: string): BracketLanguage["load"] {
  return async theme => {
    const highlighter = await getSyntaxHighlighterPromise(language);
    return (source): CodeToken[] => highlighter.codeToTokens(source, { lang: language, theme }).tokens.flatMap(line =>
      line.map(token => ({
        start: token.offset,
        end: token.offset + token.content.length,
        color: token.color,
        fontStyle: token.fontStyle,
        type: token.type,
      })),
    );
  };
}
