#!/usr/bin/env bash
# Copies the game into the portfolio site at projects/flash-sale/ (served at ellaholl.com/projects/flash-sale/).
# Usage: scripts/publish-to-site.sh [path/to/ellaholl.github.io]
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
site="${1:-$here/../ellaholl.github.io}"
dest="$site/projects/flash-sale"
mkdir -p "$dest"
cp "$here"/game/*.html "$here"/game/*.css "$here"/game/*.js "$dest/"
echo "Copied the game to $dest. Rebuild and push the site to publish it."
