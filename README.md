# Scopefold for T3 Code

![Scopefold – Folding guides for T3 Code](assets/scopefold-wordmark.png)

Adds scope tints, guides, and inline folding to supported code blocks in chat. Hover a tint column, bracket, or fold control to trace that scope. Its descendants have solid guides and unrelated scopes have dotted guides. Folding keeps both brackets and trailing punctuation on one line. Hover a folded pair to give the ellipsis more room. The code block's Copy button copies the source with all folds expanded.

Supported files open in **Scopefold preview** with source line numbers. Click **Edit file** for a writable file in the active workspace. On a local T3 connection, this also works for folders added under the project’s **Repositories** settings. T3 focuses the source editor and autosaves your edits. Use the brackets icon to return to Scopefold. Files outside the project’s folders open read-only. Links to specific lines open the regular file view so T3 can reveal the line.

## Demos

### JSON in the file side panel

![The JSON file opens with guides and line numbers. Folding a nested object preserves later source line numbers.](assets/bracket-guides-json.gif)

### Python code block in chat

![Fold a Python function body and its indented suites, then fold a nested dictionary.](assets/bracket-guides-python.gif)

## Try it

Paste a fenced block from the [chat demo](examples/chat-demo.md) into T3, or open the [JSON sample](examples/bracket-guides-demo.json) or [Python sample](examples/bracket-guides-demo.py) in a T3 workspace.

## Install

From this repository, run `bash apply.sh /path/to/t3-source` against the source for your installed T3 Code release, then build and load the custom frontend. The My T3 Frontend installer applies the patch automatically.

The plugin supplies JSON, JSONC, and Python profiles and a registration API for additional languages. Python folds indented suites such as function bodies and loops, as well as multiline parentheses, brackets, and braces. This frontend registers Enzo from its optional Enzo integration. The shared renderer does not depend on Enzo or its grammar.

Tested against T3 Code `0.1.16-nightly.20261211.6068`.

## Brand assets

[Square mark](assets/scopefold-mark.png) · [Wordmark with icon](assets/scopefold-wordmark.png)
