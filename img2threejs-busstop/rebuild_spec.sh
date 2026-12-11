#!/usr/bin/env bash
# Regenerate object-sculpt-spec.json from the starter + author_spec.py, re-attach per-material PBR evidence,
# validate strictly. Usage: ./rebuild_spec.sh
set -euo pipefail
cd "$(dirname "$0")"
S="$HOME/.claude/skills/img2threejs"
python3 "$S/forge/stage2_spec/new_sculpt_spec.py" "Bus Stop Shelter" --image reference.jpg --assessment assessment.json --out object-sculpt-spec.json --force >/dev/null
python3 author_spec.py
for m in roof-teal post-cream glass-frit alu-bench pole-grey sign-blue bin-green pavement; do
  python3 "$S/forge/stage1_intake/extract_pbr_evidence.py" "crops/$m.png" --out-dir "pbr/$m" --material-id "$m" \
    --target-threshold 0.7 --spec object-sculpt-spec.json --in-place >/dev/null
done
python3 "$S/forge/stage2_spec/validate_sculpt_spec.py" object-sculpt-spec.json --strict-quality 2>&1 | grep -v '^warning' || true
