#!/usr/bin/env bash
# usage: run_pass.sh <pass-id> [--force]
# Generates the factory for the pass, bundles the harness, captures front + two orbit views + grazing view,
# runs the Tier-1 diagnostics, and builds the comparison sheet. Judgement (scores) stays with the agent.
set -euo pipefail
cd "$(dirname "$0")"
S="$HOME/.claude/skills/img2threejs"
P="$1"; shift || true
THREE=/Users/roibenhaim/Documents/GitHub/CityZen/node_modules/three
ESB=/Users/roibenhaim/Documents/GitHub/CityZen/node_modules/.bin/esbuild
python3 "$S/forge/stage3_build/generate_threejs_factory.py" object-sculpt-spec.json --out src/createObjectModel.ts --pass-id "$P" "$@" | tail -1
"$ESB" harness/main.ts --bundle --outfile=harness/main.js --alias:three=$THREE --log-level=warning
mkdir -p renders
cp pbr/*/*.png harness/ 2>/dev/null || true
python3 neutral_maps.py >/dev/null
playwright-cli open >/dev/null 2>&1 || true
cap() { # name query
  playwright-cli goto "http://127.0.0.1:8765/harness/index.html?$2" >/dev/null 2>&1
  playwright-cli resize 1280 882 >/dev/null 2>&1
  playwright-cli eval "() => new Promise(r => { const t = setInterval(() => { if (window.__ready) { clearInterval(t); r(1); } }, 100); })" >/dev/null 2>&1
  playwright-cli screenshot --filename="renders/$P-$1.png" >/dev/null 2>&1
}
cap front "az=0&el=4&light=reference"
cap orbit35 "az=35&el=12&light=reference"
cap orbit-35 "az=-50&el=12&light=reference"
cap stripped "az=0&el=4&strip=1"
cap neutral "az=0&el=4&light=neutral"
cap grazing "az=20&el=6&light=grazing"
python3 "$S/forge/stage4_review/diagnose_render.py" --reference reference.jpg --render "renders/$P-front.png" \
  --spec object-sculpt-spec.json --pass-id "$P" --in-place --json > "renders/$P-tier1.json" || true; python3 -c "import json,sys;d=json.load(open('renders/$P-tier1.json'));print({k:v for k,v in d['checks'].items() if k!='colorDelta'}, d['passed'])"
python3 "$S/forge/stage4_review/make_comparison_sheet.py" --reference reference.jpg --render "renders/$P-front.png" \
  --out "renders/$P-cmp.png" --json | tail -3
playwright-cli close >/dev/null 2>&1 || true
rm -rf .playwright-cli
