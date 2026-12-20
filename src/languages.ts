import { getSyntaxHighlighterPromise } from "../../lib/syntaxHighlighting";
import type { BracketLanguage } from "./model";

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
  async load(theme) {
    const highlighter = await getSyntaxHighlighterPromise("json");
    return source => highlighter.codeToTokens(source, { lang: "json", theme }).tokens.flatMap(line =>
      line.map(token => ({
        start: token.offset,
        end: token.offset + token.content.length,
        color: token.color,
        fontStyle: token.fontStyle,
      })),
    );
  },
  ignore(source) {
    return Array.from(source.matchAll(/"(?:\\[\s\S]|[^"\\])*"?|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g),
      match => ({ start: match.index, end: match.index + match[0].length }));
  },
};

registerBracketLanguage("json", json);
registerBracketLanguage("jsonc", json);
