// Collects facts, missions, scenarios and stories from every dlc/*/pack.json into content.json,
// the data file of the DLC content report. Reading notes live in review.json.
// Run: node docs/dlc-report/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dlc = path.resolve(here, '../../dlc');
const review = JSON.parse(fs.readFileSync(path.join(here, 'review.json'), 'utf8'));
const LANG = { ru: 'Russian', es: 'Spanish', de: 'German', ja: 'Japanese', zh: 'Chinese', ko: 'Korean' };

const packs = fs.readdirSync(dlc).filter(d => fs.existsSync(path.join(dlc, d, 'pack.json'))).map(folder => {
  const c = JSON.parse(fs.readFileSync(path.join(dlc, folder, 'pack.json'), 'utf8')).cultures[0];
  const label = t => c.buildingOverrides?.[t]?.label ?? t.replaceAll('_', ' ');
  const flags = id => [...(review.items[id] ?? [])];
  const factTitle = Object.fromEntries((c.facts ?? []).map(f => [f.id, f.title]));
  const titles = ids => (ids ?? []).map(id => factTitle[id] ?? id);
  return {
    id: folder, name: c.name, era: c.eraLabel, startYear: c.startYear, description: c.description,
    note: review.packs[folder] ?? '',
    facts: (c.facts ?? []).map(f => {
      const fl = flags(f.id);
      const lang = f.sourceUrl?.match(/metmuseum\.org\/(ru|es|de|ja|zh|ko)\//)?.[1];
      if (!f.sourceUrl) fl.push('No source link.');
      if (lang) fl.push(`The source link points to the ${LANG[lang]} version of the page.`);
      return { id: f.id, title: f.title, year: f.yearLabel, category: f.category, summary: f.summary, body: f.body,
        source: f.sourceUrl, start: !!f.unlockOnStart, buildings: (f.relatedBuildings ?? []).map(label), flags: fl };
    }),
    missions: (c.missions ?? []).map(m => ({ id: m.id, title: m.title, subtitle: m.subtitle, briefing: m.briefing,
      completion: m.completionText, objectives: m.objectives.map(o => o.description), money: m.reward?.money,
      badge: m.reward?.badge, facts: titles(m.factIds), flags: flags(m.id) })),
    scenarios: (c.scenarios ?? []).map(s => ({ id: s.id, title: s.title, year: s.yearLabel, city: s.cityName,
      difficulty: s.difficulty, money: s.startingMoney, description: s.description, context: s.historicalContext,
      missions: s.missionIds.length, flags: flags(s.id) })),
    stories: (c.storyEvents ?? []).map(e => ({ id: e.id, title: e.title, year: e.yearLabel, narrative: e.narrative,
      trigger: e.trigger.kind === 'on_start' ? 'Plays at the start'
        : e.trigger.kind === 'game_year' ? `Plays in game year ${e.trigger.gameYear}`
        : e.trigger.kind === 'mission_completed' ? `Plays after “${c.missions.find(m => m.id === e.trigger.missionId)?.title}”`
        : e.trigger.kind === 'choice_made' ? `Plays in game year ${e.trigger.gameYear ?? 1} if the player chose “${c.storyEvents.find(x => x.id === e.trigger.eventId)?.choices.find(x => x.id === e.trigger.choiceId)?.label}”`
        : `Plays on ${e.trigger.kind.replaceAll('_', ' ')}`,
      choices: (e.choices ?? []).map(x => ({ label: x.label, description: x.description, outcome: x.outcomeText, money: x.moneyDelta ?? 0 })),
      flags: flags(e.id) })),
  };
}).sort((a, b) => a.startYear - b.startYear);

const known = new Set(packs.flatMap(p => [...p.facts, ...p.missions, ...p.scenarios, ...p.stories].map(x => x.id)));
for (const id of Object.keys(review.items)) if (!known.has(id)) console.warn(`review.json: no item "${id}" any more`);
fs.writeFileSync(path.join(here, 'content.json'), `[\n${packs.map(p => JSON.stringify(p)).join(',\n')}\n]\n`);
const n = k => packs.reduce((s, p) => s + p[k].length, 0);
console.log(`${packs.length} packs, ${n('facts')} facts, ${n('missions')} missions, ${n('scenarios')} scenarios, ${n('stories')} stories`);
