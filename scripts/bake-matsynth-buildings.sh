#!/usr/bin/env bash
# Bake tileable building PBR maps (plaster + architectural stone panels) with Matsynth
# and convert them to JPEGs in client/public/textures/street/.
#
# Usage:
#   MATSYNTH_BIN=/path/to/matsynth ./scripts/bake-matsynth-buildings.sh [size]
set -euo pipefail

SIZE="${1:-1024}"
MATSYNTH_BIN="${MATSYNTH_BIN:-/tmp/Matsynth/target/release/matsynth}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/client/public/textures/street"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

if [[ ! -x "$MATSYNTH_BIN" ]]; then
  echo "Matsynth binary not found at $MATSYNTH_BIN" >&2
  echo "Build it with: git clone https://github.com/xirtus/Matsynth.git /tmp/Matsynth && (cd /tmp/Matsynth && cargo build --release --bin matsynth)" >&2
  exit 1
fi

SUFFIX="1k"
case "$SIZE" in
  512) SUFFIX="512" ;;
  1024) SUFFIX="1k" ;;
  2048) SUFFIX="2k" ;;
  4096) SUFFIX="4k" ;;
esac

"$MATSYNTH_BIN" preset sandstone_blocks_04 --size "$SIZE" --out "$TMP"
"$MATSYNTH_BIN" preset worn_plaster_wall --size "$SIZE" --out "$TMP"

sips -s format jpeg -s formatOptions 85 "$TMP/sandstone_blocks_04_diff_${SUFFIX}.png" --out "$OUT/plaster_color.jpg" >/dev/null
sips -s format jpeg -s formatOptions 90 "$TMP/sandstone_blocks_04_nor_gl_${SUFFIX}.png" --out "$OUT/plaster_normal.jpg" >/dev/null
sips -s format jpeg -s formatOptions 85 "$TMP/sandstone_blocks_04_rough_${SUFFIX}.png" --out "$OUT/plaster_rough.jpg" >/dev/null

sips -s format jpeg -s formatOptions 85 "$TMP/worn_plaster_wall_diff_${SUFFIX}.png" --out "$OUT/stone_color.jpg" >/dev/null
sips -s format jpeg -s formatOptions 90 "$TMP/worn_plaster_wall_nor_gl_${SUFFIX}.png" --out "$OUT/stone_normal.jpg" >/dev/null
sips -s format jpeg -s formatOptions 85 "$TMP/worn_plaster_wall_rough_${SUFFIX}.png" --out "$OUT/stone_rough.jpg" >/dev/null

echo "Wrote plaster_{color,normal,rough}.jpg and stone_{color,normal,rough}.jpg to $OUT"
