#!/usr/bin/env bash
set -euo pipefail
source_dir="${1:?Pass a matching T3 Code source checkout.}"
plugin_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
git -C "$source_dir" apply --check "$plugin_dir/chat.patch" "$plugin_dir/file-preview.patch"
git -C "$source_dir" apply "$plugin_dir/chat.patch" "$plugin_dir/file-preview.patch"
target="$source_dir/apps/web/src/components/bracket-guides"
mkdir -p "$target"
cp "$plugin_dir"/src/* "$target/"
editor_target="$source_dir/apps/web/src/components/code-mirror"
if [ -f "$editor_target/installedExtensions.ts" ]; then
  cp "$plugin_dir"/editor/* "$target/"
  printf '%s\n' 'import "../bracket-guides/editorIntegration";' >> "$editor_target/installedExtensions.ts"
fi
