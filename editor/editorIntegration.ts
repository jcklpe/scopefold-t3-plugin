import { ViewPlugin } from "@codemirror/view";

import { registerCodeMirrorExtension } from "../code-mirror/editorExtensions";
import { loadBracketLanguage } from "./ScopefoldCodeBlock";
import { getBracketLanguage } from "./languages";
import { scopefoldEditorExtensions, setScopefoldParser } from "./scopefoldEditorExtensions";
import "./scopefoldEditor.css";

registerCodeMirrorExtension({
  supports: (language) => getBracketLanguage(language) !== undefined,
  create(language, theme) {
    const adapter = getBracketLanguage(language);
    if (!adapter) return { extension: [] };
    return {
      providesSyntax: true,
      extension: [
        scopefoldEditorExtensions,
        ViewPlugin.define((view) => {
          let disposed = false;
          void loadBracketLanguage(adapter, theme).then((tokenize) => {
            if (!disposed && tokenize) {
              view.dispatch({ effects: setScopefoldParser.of({ adapter, language, tokenize }) });
            }
          });
          return { destroy() { disposed = true; } };
        }),
      ],
    };
  },
});
