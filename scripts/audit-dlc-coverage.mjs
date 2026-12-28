#!/usr/bin/env node
/**
 * Audits building adaptation coverage across all CityZen DLC packs in dlc/.
 *
 * Usage:
 *   node scripts/audit-dlc-coverage.mjs [--dlc <folder>] [--strict] [--details]
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const strict = args.includes('--strict');
const showDetails = args.includes('--details');
const dlcFilterIdx = args.indexOf('--dlc');
const dlcFilter = dlcFilterIdx >= 0 ? args[dlcFilterIdx + 1] : null;

const btFile = fs.readFileSync(path.resolve('shared/src/types/building.ts'), 'utf8');
const enumStart = btFile.indexOf('export enum BuildingType {');
const enumEnd = btFile.indexOf('}', enumStart);
const enumBody = btFile.slice(enumStart, enumEnd);
const allTypes = [...enumBody.matchAll(/^\s+[A-Z0-9_]+ = '([^']+)',/gm)].map(m => m[1]);

const isPlaceableBuilding = t => !(
  t.startsWith('road_')
  || t === 'rail_track'
  || t === 'rail_electrified'
  || t === 'rail_crossing'
  || t.startsWith('utility_')
  || t.startsWith('stunt_')
  || t.startsWith('zone_')
);

const placeable = allTypes.filter(isPlaceableBuilding);

const dlcRoot = path.resolve('dlc');
const dirs = fs.readdirSync(dlcRoot)
  .filter(d => fs.existsSync(path.join(dlcRoot, d, 'pack.json')))
  .filter(d => !dlcFilter || d === dlcFilter)
  .sort();

let totalEnabled = 0;
let totalAdapted = 0;
let totalMissing = 0;
const missingByType = new Map();

console.log(`${'DLC'.padEnd(20)} ${'Enabled'.padStart(7)} ${'Adapted'.padStart(7)} ${'Missing'.padStart(7)} ${'Cov'.padStart(5)}  Zones(R/C/I)`);
console.log('-'.repeat(66));

for (const dir of dirs) {
  const pack = JSON.parse(fs.readFileSync(path.join(dlcRoot, dir, 'pack.json'), 'utf8'));
  const c = (pack.cultures && pack.cultures[0]) || pack;

  const disabled = new Set(c.disabledBuildings || []);
  for (const [k, v] of Object.entries(c.buildingOverrides || {})) {
    if (v?.disabled) disabled.add(k);
  }

  const modeled = new Set();
  let zoneRes = 0;
  let zoneCom = 0;
  let zoneInd = 0;

  for (const b of c.buildings || []) {
    if (b.kind === 'building' && b.buildingType) {
      modeled.add(b.buildingType);
    } else if (b.zoneType === 'commercial') {
      zoneCom++;
    } else if (b.zoneType === 'industrial') {
      zoneInd++;
    } else {
      zoneRes++;
    }
  }

  if (c.waterworksModels?.pump || c.rules?.waterWheels) modeled.add('water_pump_station');
  if (c.waterworksModels?.tower || c.rules?.aqueducts) modeled.add('water_tower');
  if (c.waterworksModels?.treatment || c.rules?.aqueducts) modeled.add('water_treatment');

  const enabled = placeable.filter(t => !disabled.has(t));
  const missing = enabled.filter(t => !modeled.has(t));
  const adapted = enabled.length - missing.length;
  const pct = enabled.length ? Math.round((100 * adapted) / enabled.length) : 100;

  totalEnabled += enabled.length;
  totalAdapted += adapted;
  totalMissing += missing.length;
  for (const t of missing) {
    missingByType.set(t, (missingByType.get(t) || 0) + 1);
  }

  console.log(
    `${dir.padEnd(20)} ${String(enabled.length).padStart(7)} ${String(adapted).padStart(7)} ${String(missing.length).padStart(7)} ${(pct + '%').padStart(5)}  ${zoneRes}/${zoneCom}/${zoneInd}`,
  );

  if (showDetails && missing.length > 0) {
    console.log(`  Missing (${missing.length}): ${missing.join(', ')}`);
  }
}

console.log('-'.repeat(66));
const totalPct = totalEnabled ? Math.round((100 * totalAdapted) / totalEnabled) : 100;
console.log(
  `${'TOTAL'.padEnd(20)} ${String(totalEnabled).padStart(7)} ${String(totalAdapted).padStart(7)} ${String(totalMissing).padStart(7)} ${(totalPct + '%').padStart(5)}`,
);

if (showDetails && missingByType.size > 0) {
  console.log('\nMissing frequency across audited DLCs:');
  for (const [t, n] of [...missingByType.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(n).padStart(2)}/${dirs.length}  ${t}`);
  }
}

if (strict && totalMissing > 0) {
  console.error(`\nFAIL: ${totalMissing} enabled building slot(s) across ${dirs.length} DLC(s) lack era-adapted models.`);
  process.exit(1);
}
