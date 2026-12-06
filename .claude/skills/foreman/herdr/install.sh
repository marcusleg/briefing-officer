#!/usr/bin/env bash
# Installs the foreman's herdr mods, every folder beside this script, into
# herdr's mods folder.
#
# Usage: install.sh
set -euo pipefail

here=$(dirname "$0")
mods=${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods

# A copy, not a link: herdr reloads a mod when files in its own folder change,
# and writes its type files beside the mod's.
for src in "$here"/*/; do
  name=$(basename "$src")
  mkdir -p "$mods/$name"
  for file in main.js mod.json; do
    cmp -s "$src/$file" "$mods/$name/$file" || cp "$src/$file" "$mods/$name/$file"
  done
done
