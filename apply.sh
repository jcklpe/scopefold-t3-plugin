#!/usr/bin/env bash
set -euo pipefail
source_dir="${1:?Pass a matching T3 Code source checkout.}"
plugin_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
git -C "$source_dir" apply "$plugin_dir/chat.patch" "$plugin_dir/file-preview.patch"
target="$source_dir/apps/web/src/components/bracket-guides"
mkdir -p "$target"
cp "$plugin_dir"/src/* "$target/"
