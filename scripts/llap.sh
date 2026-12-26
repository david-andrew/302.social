#!/bin/sh
# Maintainer helper only. Serve docs/ as-is. Copy a reviewed commit, never a local working tree.
set -eu
cd "$(dirname "$0")/.."
repo=${LLAP_DIR:-../llap}
pinned=$(head -1 docs/protocol/revision.txt)
case "${1:-check}" in
  check) rev=$pinned;;
  update) rev=$(git -C "$repo" rev-parse --verify "${2:?Pass a reviewed commit}^{commit}") ;;
  *) echo 'Use check, or update with a reviewed commit' >&2; exit 2 ;;
esac
sync_file() {
  case "$1" in
    words/*) target="docs/$1" ;;
    *) target=docs/protocol/${2:-${1##*/}} ;;
  esac
  git -C "$repo" cat-file -e "$rev:$1"
  if [ "${mode}" = check ]; then
    git -C "$repo" show "$rev:$1" | cmp - "$target"
  else
    git -C "$repo" show "$rev:$1" > "$target"
  fi
}
mode=${1:-check}
for name in agreements alerts approval audience author bonds call changes channel codec content content-channel connection consensus delivery device-inbox device-return devices encounter envelope events extensions fields history links live locks mail media membership nearby network network-file pairing qr-parts reach receipts relay-access relay-view rendezvous review routes sharing statement tools transfer translations words; do
  sync_file "protocol/$name.js"
done
sync_file docs/protocol.md
sync_file docs/vectors.json
sync_file docs/comparison.json
sync_file docs/meetings.txt
sync_file docs/replay.json
if [ "$mode" = update ]; then mkdir -p docs/words; fi
for name in LICENSE english spanish french italian portuguese czech japanese korean chinese_simplified chinese_traditional; do
  sync_file "words/$name.txt"
done
sync_file docs/CC0-1.0.txt
sync_file LICENSE MPL-2.0.txt
if [ "$mode" = update ]; then printf '%s\n' "$rev" > docs/protocol/revision.txt; fi
printf 'LLAP %s\n' "$rev"
