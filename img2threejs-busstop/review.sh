#!/usr/bin/env bash
# usage: review.sh <pass> <fidelity> <action> "<summary>" "<mismatches>" <layers-json> <features-json-file>
cd "$(dirname "$0")"; S="$HOME/.claude/skills/img2threejs"
python3 "$S/forge/stage4_review/append_review.py" object-sculpt-spec.json --pass-id "$1" --fidelity "$2" --action "$3" \
  --summary "$4" --mismatches "$5" --reference-screenshot reference.jpg --render-screenshot "renders/$1-front.png" \
  --comparison-image "renders/$1-cmp.png" --ai-vision-score "$2" --layer-scores-json "$6" --feature-reviews-json "$7" \
  --map-stripped-render "renders/$1-stripped.png" --camera-view front --in-place 2>&1 | tail -15
