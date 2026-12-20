# Bracket guides for T3 Code

Adds scope tints, guides, and inline folding to supported code blocks in chat. Hover a tint column, bracket, or fold control to trace that scope. Its descendants have solid guides and unrelated scopes have dotted guides. Folding keeps both brackets and trailing punctuation on one line. The code block's Copy button copies the source with all folds expanded.

In the file toolbar, choose **Bracket guides preview** to open a read-only folding view. Choose it again to return to the normal file view. Opening a line link uses the normal view so the editor can reveal that line.

## Try it

Paste a fenced block from the [chat demo](examples/chat-demo.md) into T3. For the file toolbar, open the [JSON sample](examples/bracket-guides-demo.json) in a T3 workspace and toggle **Bracket guides preview**.

## Install

From this repository, run `bash apply.sh /path/to/t3-source` against the source for your installed T3 Code release, then build and load the custom frontend. The My T3 Frontend installer applies the patch automatically.

The plugin supplies JSON and JSONC profiles and a registration API for additional languages. This frontend registers Enzo from its optional Enzo integration. The shared renderer does not depend on Enzo or its grammar.

Tested against T3 Code `0.1.16-nightly.20261211.6068`.
