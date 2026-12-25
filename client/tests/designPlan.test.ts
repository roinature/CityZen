import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { DesignBriefing } from '../src/desktop/pascalAgentProtocol.ts';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { MAX_DESIGN_STEPS, designBriefing, designFollowUp, designMessages, parseDesignPlan } = await import('../src/agent/designPlan.ts');
const { resolveItemId, resolveLevelId, resolveZoneId, sanitizePascalMessage } = await import('../src/desktop/pascalAgentHelpers.ts');

const briefing: DesignBriefing = {
  viewingLevelId: 'level_up',
  levels: [
    {
      id: 'level_ground', name: 'Ground floor', floor: 0, roof: false, items: 2,
      rooms: [{ id: 'zone_hall', name: 'Hall', polygon: [[0, -8], [8, -8], [8, 0], [0, 0]] }],
      walls: [{ id: 'wall_street', start: [8, 0], end: [0, 0], doors: 1, windows: 0 }],
    },
    {
      id: 'level_up', name: 'Floor 1', floor: 1, roof: false, items: 0,
      rooms: [{ id: 'zone_loft', name: 'Loft', polygon: [[0, -8], [8, -8], [8, 0], [0, 0]] }],
      walls: [
        { id: 'wall_back', start: [0, -8], end: [8, -8], doors: 0, windows: 2 },
        { id: 'wall_front', start: [8, 0], end: [0, 0], doors: 0, windows: 0 },
      ],
    },
    { id: 'level_roof', name: 'Roof', floor: 2, roof: true, items: 0, rooms: [], walls: [] },
  ],
};

test('the briefing details the floor being viewed and lists the rest', () => {
  const text = designBriefing(briefing);
  assert.match(text, /level_up "Floor 1": 1 rooms, 2 walls, 0 items \(the floor being viewed\)/);
  assert.match(text, /level_roof "Roof": the roof/);
  assert.match(text, /x from 0 to 8, z from -8 to 0\. The street wall is at z = 0\./);
  assert.match(text, /zone_loft "Loft" 64 m2, corners \[0,-8\] \[8,-8\] \[8,0\] \[0,0\]/);
  assert.match(text, /wall_back \[0,-8\] to \[8,-8\], 2 windows/);
  assert.match(text, /"Ground floor": zone_hall "Hall"/);
  assert.doesNotMatch(text, /wall_street/);
});

test('the briefing falls back to the lowest storey when a roof or nothing is viewed', () => {
  assert.match(designBriefing({ ...briefing, viewingLevelId: 'level_roof' }), /level_ground "Ground floor".*\(the floor being viewed\)/);
  assert.equal(designBriefing({ viewingLevelId: null, levels: [] }), 'The building has no storeys yet.');
});

test('a plan is read through fences, thinking and stray fields', () => {
  const { plan, problems } = parseDesignPlan(`<think>hmm</think>Here you go:
\`\`\`json
{"summary": "Adds a bedroom", "steps": [
  {"tool": "paint", "targets": ["wall_back"], "color": "#AA5533", "zoneId": null},
  {"tool": "create_room", "name": "Bedroom", "polygon": [[0,-8],[4,-8],[4,-4],[0,-4]], "levelId": "level_up",
   "doors": [{"wallIndex": 2, "t": 0.5, "style": "fancy"}, {"t": 0.2}], "windows": []},
  {"tool": "furnish_room", "input": {"zoneId": "zone_loft", "roomType": "bedroom"}},
  {"tool": "place_in_room", "zoneId": "zone_loft", "item": "sofa"},
  {"tool": "delete_zone", "zoneId": "zone_loft"},
  {"tool": "duplicate_level", "level": "level_up"}
]}
\`\`\``);
  assert.deepEqual(problems, []);
  assert.equal(plan?.summary, 'Adds a bedroom');
  assert.deepEqual(plan?.steps, [
    { tool: 'paint', input: { targets: ['wall_back'], color: '#AA5533' } },
    { tool: 'create_room', input: { name: 'Bedroom', polygon: [[0, -8], [4, -8], [4, -4], [0, -4]], level: 'level_up', doors: [{ wallIndex: 2, t: 0.5 }] } },
    { tool: 'furnish_room', input: { zoneId: 'zone_loft', roomType: 'bedroom' } },
    { tool: 'place_in_room', input: { zoneId: 'zone_loft', assetId: 'sofa' } },
    { tool: 'delete_zone', input: { zoneId: 'zone_loft', contents: 'delete' } },
    { tool: 'duplicate_level', input: { levelId: 'level_up' } },
  ]);
});

test('steps that do not check out are left out with the reason', () => {
  const { plan, problems } = parseDesignPlan(JSON.stringify({ summary: '', steps: [
    { tool: 'clear_scene' },
    { tool: 'create_room', name: 'Den', polygon: [[0, 0], [1, 1]] },
    { tool: 'paint', targets: ['wall_back'], color: 'red' },
    { tool: 'furnish_room', zoneId: 'zone_loft', roomType: 'garage' },
    { tool: 'create_roof', roofType: 'hip' },
  ] }));
  assert.deepEqual(plan?.steps, [{ tool: 'create_roof', input: { roofType: 'hip' } }]);
  assert.equal(problems.length, 4);
  assert.match(problems[0], /Step 1: unknown tool "clear_scene"/);
});

test('an unreadable answer gives no plan, and a long one is cut', () => {
  assert.equal(parseDesignPlan('I cannot help with that.').plan, null);
  assert.equal(parseDesignPlan('{"summary": "x"}').plan, null);
  const many = Array.from({ length: MAX_DESIGN_STEPS + 3 }, () => ({ tool: 'add_level' }));
  const { plan, problems } = parseDesignPlan(JSON.stringify(many));
  assert.equal(plan?.steps.length, MAX_DESIGN_STEPS);
  assert.deepEqual(problems, [`Only the first ${MAX_DESIGN_STEPS} steps are used`]);
});

test('the follow-up carries the refusals and the building as it now is', () => {
  const first = designMessages(briefing, '  add a bedroom ');
  assert.equal(first.length, 2);
  assert.match(first[1].content, /REQUEST\nadd a bedroom$/);
  const next = designFollowUp(first, '{"steps":[]}', [
    { tool: 'paint', ok: true, detail: 'Painted.' },
    { tool: 'delete_node', ok: false, detail: 'Node not found: wall_x.' },
  ], briefing);
  assert.equal(next.length, 4);
  assert.equal(next[2].role, 'assistant');
  assert.match(next[3].content, /1\. paint: done\. Painted\.\n2\. delete_node: REFUSED\. Node not found: wall_x\./);
  assert.match(next[3].content, /LEVELS \(bottom to top\)/);

  const withInput = designFollowUp(first, '{"steps":[]}', [
    { tool: 'create_room', ok: false, detail: 'Overlap', input: { name: 'Gym', level: 'level_ground' } },
  ], briefing);
  assert.match(withInput[3].content, /sent: \{"name":"Gym","level":"level_ground"\}/);
});

test('resolveLevelId resolves aliases like ground_floor and floor numbers', () => {
  const nodes = {
    level_abc: { id: 'level_abc', type: 'level', name: 'Ground floor', level: 0 },
    level_def: { id: 'level_def', type: 'level', name: 'Floor 1', level: 1 },
    level_ghi: { id: 'level_ghi', type: 'level', name: 'Floor 4', level: 4 },
    level_roof: { id: 'level_roof', type: 'level', name: 'Roof', level: 5 },
    roof_1: { id: 'roof_1', type: 'roof', parentId: 'level_roof' },
  };
  assert.deepEqual(resolveLevelId(nodes, 'level_abc'), { id: 'level_abc' });
  const gf = resolveLevelId(nodes, 'ground_floor');
  assert.equal('id' in gf && gf.id, 'level_abc');
  assert.match('note' in gf ? gf.note ?? '' : '', /ground_floor.*level_abc/);

  const f1 = resolveLevelId(nodes, 'floor_1');
  assert.equal('id' in f1 && f1.id, 'level_def');

  const f4 = resolveLevelId(nodes, '4th floor');
  assert.equal('id' in f4 && f4.id, 'level_ghi');

  const top = resolveLevelId(nodes, 'top');
  assert.equal('id' in top && top.id, 'level_ghi');

  const missing = resolveLevelId(nodes, 'basement_9');
  assert.ok('error' in missing);
  assert.match(missing.error, /level_abc \("Ground floor"\)/);
  assert.doesNotMatch(missing.error, /list_levels/);
});

test('resolveZoneId resolves room names preferring the active level', () => {
  const nodes = {
    zone_1: { id: 'zone_1', type: 'zone', name: 'Gym', parentId: 'level_0' },
    zone_2: { id: 'zone_2', type: 'zone', name: 'Gym', parentId: 'level_1' },
    zone_3: { id: 'zone_3', type: 'zone', name: 'Kitchen', parentId: 'level_0' },
  };
  assert.deepEqual(resolveZoneId(nodes, 'zone_1', 'level_1'), { id: 'zone_1' });
  const onActive = resolveZoneId(nodes, 'gym', 'level_1');
  assert.equal('id' in onActive && onActive.id, 'zone_2');
  const onOther = resolveZoneId(nodes, 'Kitchen', 'level_1');
  assert.equal('id' in onOther && onOther.id, 'zone_3');
  const missing = resolveZoneId(nodes, 'Sauna', 'level_0');
  assert.ok('error' in missing);
  assert.match(missing.error, /zone_1 \("Gym"\)/);
  assert.doesNotMatch(missing.error, /get_zones/);
});

test('sanitizePascalMessage removes references to unavailable tools', () => {
  assert.equal(
    sanitizePascalMessage('Level not found: ground_floor. Use an id list_levels returned.'),
    'Level not found: ground_floor.',
  );
  assert.equal(
    sanitizePascalMessage('Created room. Call view_scene to check it.'),
    'Created room.',
  );
});

test('designBriefing lists items on the viewed floor when present', () => {
  const withItems: DesignBriefing = {
    ...briefing,
    levels: briefing.levels.map(level => level.id === 'level_up'
      ? {
        ...level,
        items: 2,
        itemList: [
          { id: 'item_table', name: 'Dining table', position: [3, -4] },
          { id: 'item_cactus', name: 'Cactus', position: [3, -4], on: 'Dining table' },
        ],
      }
      : level),
  };
  const text = designBriefing(withItems);
  assert.match(text, /ITEMS on "Floor 1"/);
  assert.match(text, /item_table "Dining table" at \[3,-4\]/);
  assert.match(text, /item_cactus "Cactus" at \[3,-4\] \(on "Dining table"\)/);
});

test('parseDesignPlan supports allowDuplicate, place_items, and move_node', () => {
  const { plan, problems } = parseDesignPlan(JSON.stringify({
    summary: 'Places cactus on the table and moves a chair',
    steps: [
      { tool: 'place_in_room', zoneId: 'zone_loft', assetId: 'cactus', allowDuplicate: true },
      { tool: 'place_items', items: [{ assetId: 'cactus', targetNodeId: 'item_table' }] },
      { tool: 'place_items', assetId: 'lamp', on: 'item_table' },
      { tool: 'place_items', items: { name: 'cactus', target: 'item_table' } },
      { tool: 'move_node', id: 'item_table', to: [4, -4], rotation: 90 },
      { tool: 'duplicate_level', levelId: 'level_ground', count: 15 },
      { tool: 'add_level', position: 'above', times: 25 },
    ],
  }));
  assert.deepEqual(problems, []);
  assert.deepEqual(plan?.steps, [
    { tool: 'place_in_room', input: { zoneId: 'zone_loft', assetId: 'cactus', allowDuplicate: true } },
    { tool: 'place_items', input: { items: [{ assetId: 'cactus', targetNodeId: 'item_table' }] } },
    { tool: 'place_items', input: { items: [{ assetId: 'lamp', targetNodeId: 'item_table' }] } },
    { tool: 'place_items', input: { items: [{ assetId: 'cactus', targetNodeId: 'item_table' }] } },
    { tool: 'move_node', input: { id: 'item_table', to: [4, -4], rotation: 90 } },
    { tool: 'duplicate_level', input: { levelId: 'level_ground', count: 15 } },
    { tool: 'add_level', input: { position: 'above', count: 20 } },
  ]);
});

test('resolveItemId matches item names preferring the active level', () => {
  const nodes = {
    item_1: { id: 'item_1', type: 'item', name: 'Dining table', parentId: 'level_0' },
    item_2: { id: 'item_2', type: 'item', name: 'Dining table', parentId: 'level_1' },
    item_3: { id: 'item_3', type: 'item', name: 'Cactus', parentId: 'item_2' },
  };
  assert.deepEqual(resolveItemId(nodes, 'item_1', 'level_1'), { id: 'item_1' });
  const active = resolveItemId(nodes, 'table', 'level_1');
  assert.equal(active?.id, 'item_2');
  const nested = resolveItemId(nodes, 'cactus', 'level_1');
  assert.equal(nested?.id, 'item_3');
});
