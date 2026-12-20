# Scopefold for T3 Code

![Scopefold – Folding guides for T3 Code](assets/scopefold-wordmark.png)

Adds scope tints, guides, and inline folding to supported code blocks in chat. Hover a tint column, bracket, or fold control to trace that scope. Its descendants have solid guides and unrelated scopes have dotted guides. Folding keeps both brackets and trailing punctuation on one line. Hover a folded pair to give the ellipsis more room. The code block's Copy button copies the source with all folds expanded.

With CodeMirror for T3 installed, open a supported workspace file and edit it directly. Scopefold’s colors, guides, line numbers, and folding work in the same editor. Use the gutter chevron to fold and click either bracket or the ellipsis to unfold. Copy and autosave include the text inside folds. Links to hidden lines unfold the surrounding scopes. Select code and click **Comment** to open a popover beside the selection. **Post comment** attaches the selected lines and your comment to the chat draft. The gutter action and `Mod+Alt+M` also open a comment. [My T3 Frontend](https://github.com/jcklpe/my-t3-custom-frontend) also enables editing in local tracked folders through a separate frontend patch.

## Demos

### JSON in the file side panel

![The JSON file opens with guides and line numbers. Folding a nested object preserves later source line numbers.](assets/bracket-guides-json.gif)

### Python code block in chat

![Fold a Python function body and its indented suites, then fold a nested dictionary.](assets/bracket-guides-python.gif)

## Try it

Paste a fenced block from the [chat demo](examples/chat-demo.md) into T3, or open the [JSON sample](examples/bracket-guides-demo.json) or [Python sample](examples/bracket-guides-demo.py) in a T3 workspace.

## Install

From this repository, run `bash apply.sh /path/to/t3-source` against the source for your installed T3 Code release. Install the web dependencies, then build and load the custom frontend. For editable guides and folding, apply the CodeMirror for T3 plugin before applying Scopefold. The My T3 Frontend installer applies both in that order. Scopefold also works by itself for chat code blocks and read-only file previews.

The plugin supplies JSON, JSONC, and Python profiles and a registration API for additional languages. Python folds indented suites such as function bodies and loops, as well as multiline parentheses, brackets, and braces. This frontend registers Enzo from its optional Enzo integration. The shared renderer does not depend on Enzo or its grammar.

Tested against T3 Code `0.1.16-nightly.20261211.6068`.

## Brand assets

[Square mark](assets/scopefold-mark.png) · [Wordmark with icon](assets/scopefold-wordmark.png)
