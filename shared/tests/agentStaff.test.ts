import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENT_TRAITS,
  BuildingType,
  CityRoom,
  DEFAULT_AGENT_LIMITS,
  MAX_AGENT_GOALS,
  MAX_AGENT_STAFF,
  ZoneDensity,
  addressedPersona,
  administrationBriefing,
  agentSystemPrompt,
  applyOfficeStep,
  createAdministration,
  createEmptyGrid,
  endTurn,
  executeAgentPlan,
  nextSpeaker,
  openGoals,
  parseAgentPlan,
  personaSeat,
  reviveAdministration,
  roster,
  seatOps,
  staffMessages,
  type AgentCommandTarget,
} from '../dist/index.js';

function makeRoom(): CityRoom {
  const room = new CityRoom('c-staff', 'Staffville', 'p1', 'Player');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 5e9;
  room.unlimitedMoney = true;
  for (let x = 20; x < 40; x++) room.placeBuilding('p1', { x, z: 30 }, BuildingType.ROAD_STREET, undefined, 'EW');
  for (let x = 20; x < 40; x++) room.placeBuilding('p1', { x, z: 29 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW);
  for (const b of room.state.buildings) delete b.construction;
  room.unlimitedMoney = false;
  return room;
}

test('each town gets its own mayor, and the same town always the same one', () => {
  const a = createAdministration('town-a'), again = createAdministration('town-a');
  assert.deepEqual(a, again);
  const mayors = ['town-a', 'town-b', 'town-c', 'town-d', 'town-e', 'town-f'].map(seed => createAdministration(seed).mayor);
  assert.ok(new Set(mayors.map(m => m.name)).size >= 5, 'names differ from town to town');
  assert.ok(new Set(mayors.map(m => `${m.traits}|${m.voice}`)).size >= 5, 'so do characters');
  for (const mayor of mayors) {
    assert.equal(mayor.traits.length, 2);
    assert.notEqual(mayor.traits[0], mayor.traits[1]);
    assert.ok(mayor.traits.every(id => AGENT_TRAITS.some(t => t.id === id)));
    assert.ok(!(mayor.traits.includes('bold') && mayor.traits.includes('cautious')), 'no one is both bold and cautious');
  }
});

test('the mayor hires staff with characters of their own, up to the limit, and can let them go', () => {
  const admin = createAdministration('hall');
  const hire = (title: string, department: 'finance' | 'utilities' | 'planning' | 'services') =>
    applyOfficeStep(admin, admin.mayor, { op: 'hire', title, department, brief: `Look after ${department}` });
  const first = hire('Treasurer', 'finance');
  assert.ok(first.ok);
  assert.match(first.detail, /Hired .+ as Treasurer \(finance\)/);
  assert.equal(admin.staff[0].id, 's1');
  assert.equal(admin.staff[0].brief, 'Look after finance');
  assert.equal(hire('treasurer', 'finance').ok, false, 'one of each title');
  hire('City engineer', 'utilities'); hire('Planner', 'planning'); hire('Head of services', 'services');
  assert.equal(admin.staff.length, MAX_AGENT_STAFF);
  assert.match(hire('Deputy', 'services').detail, /full/);
  assert.equal(new Set(roster(admin).map(p => p.name)).size, 5, 'no shared names');
  assert.equal(applyOfficeStep(admin, admin.staff[0], { op: 'hire', title: 'Aide', department: 'finance' }).ok, false, 'staff do not hire');

  applyOfficeStep(admin, admin.mayor, { op: 'goal', goal: 'Repay every loan', owner: 's1' });
  const gone = applyOfficeStep(admin, admin.mayor, { op: 'dismiss', staffId: 's1' });
  assert.ok(gone.ok);
  assert.equal(admin.staff.length, 3);
  assert.equal(admin.goals[0].owner, 'mayor', 'their goals go back to the mayor');
  assert.equal(hire('Auditor', 'finance').ok, true);
  assert.equal(admin.staff.at(-1)!.id, 's5', 'ids are never reused');
});

test('goals stay on the agenda until closed, by the mayor or their owner', () => {
  const admin = createAdministration('goals');
  applyOfficeStep(admin, admin.mayor, { op: 'hire', title: 'Planner', department: 'planning' });
  const [planner] = admin.staff;
  assert.equal(applyOfficeStep(admin, planner, { op: 'goal', goal: 'Sprawl' }).ok, false, 'only the mayor sets goals');
  assert.ok(applyOfficeStep(admin, admin.mayor, { op: 'goal', goal: 'Reach 5,000 residents' }).ok);
  assert.ok(applyOfficeStep(admin, admin.mayor, { op: 'goal', goal: 'A new east district', owner: 's1' }).ok);
  assert.equal(applyOfficeStep(admin, admin.mayor, { op: 'goal', goal: 'reach 5,000 residents' }).ok, false, 'no duplicates');
  assert.deepEqual(admin.goals.map(g => [g.id, g.owner]), [['g1', 'mayor'], ['g2', 's1']]);
  assert.equal(applyOfficeStep(admin, planner, { op: 'closeGoal', goalId: 'g1', outcome: 'done' }).ok, false, 'not the planner\'s goal');
  assert.ok(applyOfficeStep(admin, planner, { op: 'closeGoal', goalId: 'g2', outcome: 'done' }).ok);
  assert.deepEqual(openGoals(admin).map(g => g.id), ['g1']);
  for (let i = 0; i < MAX_AGENT_GOALS - 1; i++) assert.ok(applyOfficeStep(admin, admin.mayor, { op: 'goal', goal: `Goal ${i}` }).ok);
  assert.match(applyOfficeStep(admin, admin.mayor, { op: 'goal', goal: 'One too many' }).detail, /agenda is full/);
});

test('turns go round the town hall, and each member keeps their last few notes', () => {
  const admin = createAdministration('turns');
  applyOfficeStep(admin, admin.mayor, { op: 'hire', title: 'Treasurer', department: 'finance' });
  const order: string[] = [];
  for (let i = 0; i < 5; i++) {
    const speaker = nextSpeaker(admin);
    order.push(speaker.id);
    endTurn(admin, speaker, `note ${i}`);
  }
  assert.deepEqual(order, ['mayor', 's1', 'mayor', 's1', 'mayor']);
  assert.deepEqual(admin.mayor.notes, ['note 0', 'note 2', 'note 4']);
  endTurn(admin, admin.mayor, 'note 6');
  assert.deepEqual(admin.mayor.notes, ['note 2', 'note 4', 'note 6'], 'the oldest note is forgotten');
});

test('a chat message goes to whoever it names, else to the mayor', () => {
  const admin = createAdministration('chat');
  applyOfficeStep(admin, admin.mayor, { op: 'hire', title: 'Treasurer', department: 'finance' });
  const [treasurer] = admin.staff;
  assert.equal(addressedPersona(admin, 'lower the taxes please'), admin.mayor);
  assert.equal(addressedPersona(admin, `${treasurer.name.split(' ')[0]}, lower the taxes`), treasurer);
  assert.equal(addressedPersona(admin, 'hey treasurer: lower the taxes'), treasurer);
  assert.equal(addressedPersona(admin, '@s1 lower the taxes'), treasurer);
  assert.equal(addressedPersona(admin, 'Mayor, build a park'), admin.mayor);
});

test('a member is told who they are, what is on the agenda and what was said, and given only their commands', () => {
  const room = makeRoom();
  const admin = createAdministration('prompt');
  applyOfficeStep(admin, admin.mayor, { op: 'hire', title: 'Treasurer', department: 'finance', brief: 'Get income positive' });
  applyOfficeStep(admin, admin.mayor, { op: 'goal', goal: 'Repay every loan', owner: 's1' });
  const [treasurer] = admin.staff;
  endTurn(admin, treasurer, 'Raise commercial tax next if income is still negative');

  const [system, user] = staffMessages(room.state, 'autopilot', '', null, {}, admin, treasurer,
    [{ from: 'Player', text: 'Keep taxes   under 10' }, { from: admin.mayor.name, text: 'Understood.' }]);
  assert.match(system.content, new RegExp(`^You are ${treasurer.name}, Treasurer of Staffville`));
  assert.match(system.content, new RegExp(`working for Mayor ${admin.mayor.name}`));
  assert.match(system.content, /The mayor's brief to you: Get income positive/);
  assert.match(system.content, /"op":"setTaxes"/);
  assert.match(system.content, /"op":"closeGoal"/);
  for (const op of ['zone', 'road', 'build', 'maintain', 'hire', 'goal"']) assert.doesNotMatch(system.content, new RegExp(`"op":"${op}`), `${op} is not finance's`);
  assert.match(system.content, /"thought":/);
  assert.match(user.content, /- s1: .+, Treasurer \[finance\] \(you\): Get income positive/);
  assert.match(user.content, /- g1 \(yours, open for 1 turn\): Repay every loan/);
  assert.match(user.content, /YOUR NOTES from earlier turns\n- Raise commercial tax next/);
  assert.match(user.content, /GROUP CHAT \(latest last\)\n- Player: Keep taxes under 10\n/);
  assert.match(user.content, /REPORT:\nTOWN "Staffville"/);

  const mayorPrompt = agentSystemPrompt('autopilot', { seat: personaSeat(admin, admin.mayor, 'Staffville') });
  for (const op of ['hire', 'dismiss', 'goal', 'zone', 'setTaxes']) assert.match(mayorPrompt, new RegExp(`"op":"${op}"`));
  assert.match(mayorPrompt, /Think long term/);
  assert.deepEqual(seatOps({ intro: '', department: 'finance' }), ['setTaxes', 'takeLoan', 'repayLoan', 'closeGoal', 'wait', 'find', 'report']);
  assert.doesNotMatch(agentSystemPrompt('advisor'), /"op":"hire"|"thought"/, 'the plain planner is as it was');
  assert.match(administrationBriefing(createAdministration('empty'), createAdministration('empty').mayor), /AGENDA\n- empty: set goals with "goal"/);
});

test('a plan carries a thought and a note, and office steps are read', () => {
  const { plan, problems } = parseAgentPlan(JSON.stringify({
    thought: ' Money first. ', summary: 'Sets up the town hall', note: 'Check income next turn',
    steps: [
      { op: 'goal', goal: 'Reach 5,000 residents', owner: 's1' },
      { op: 'hire', role: 'Treasurer', department: 'Finance', brief: 'Balance the books' },
      { op: 'hire', title: 'Chief of fun', department: 'parties' },
      { op: 'closeGoal', goalId: 'g1' },
      { op: 'dismiss', staffId: 's2' },
    ],
  }));
  assert.equal(plan?.thought, 'Money first.');
  assert.equal(plan?.note, 'Check income next turn');
  assert.deepEqual(plan?.steps, [
    { op: 'goal', goal: 'Reach 5,000 residents', owner: 's1' },
    { op: 'hire', title: 'Treasurer', department: 'finance', brief: 'Balance the books' },
    { op: 'closeGoal', goalId: 'g1', outcome: 'done' },
    { op: 'dismiss', staffId: 's2' },
  ]);
  assert.match(problems[0], /Step 3: hire needs a department/);
  assert.equal(parseAgentPlan('<think>Power is short.</think>{"summary":"","steps":[]}').plan?.thought, 'Power is short.');
});

test('staff plans are held to their department, and office steps change the administration', () => {
  const room = makeRoom();
  const admin = createAdministration('exec');
  applyOfficeStep(admin, admin.mayor, { op: 'hire', title: 'Treasurer', department: 'finance' });
  const [treasurer] = admin.staff;
  const ops: string[] = [];
  const target = (by: typeof treasurer): AgentCommandTarget => ({
    unlimitedMoney: false,
    city: () => room.state,
    command(op, args) {
      ops.push(op);
      return op === 'tax' ? room.setTaxRates(args.taxRates as never) : { success: true };
    },
    office: step => applyOfficeStep(admin, by, step),
  });

  const staffResults = executeAgentPlan({ summary: '', steps: [
    { op: 'setTaxes', residential: 8 },
    { op: 'zone', kind: 'residential', lots: 4, density: ZoneDensity.LOW },
    { op: 'maintain', categories: ['power'], budgetShare: 0.5 },
    { op: 'hire', title: 'Aide', department: 'finance' },
  ] }, target(treasurer), { ...DEFAULT_AGENT_LIMITS, department: 'finance' });
  assert.deepEqual(staffResults.map(r => r.ok), [true, false, false, false]);
  assert.match(staffResults[1].detail, /"zone" is not finance's to decide/);
  assert.deepEqual(ops, ['tax'], 'nothing outside the department reached the game');

  const mayorResults = executeAgentPlan({ summary: '', steps: [
    { op: 'goal', goal: 'Reach 5,000 residents' },
    { op: 'hire', title: 'City engineer', department: 'utilities' },
  ] }, target(admin.mayor), DEFAULT_AGENT_LIMITS);
  assert.deepEqual(mayorResults.map(r => r.ok), [true, true]);
  assert.equal(admin.staff.length, 2);
  assert.equal(openGoals(admin).length, 1);

  const bare = executeAgentPlan({ summary: '', steps: [{ op: 'goal', goal: 'x' }] }, { ...target(admin.mayor), office: undefined }, DEFAULT_AGENT_LIMITS);
  assert.match(bare[0].detail, /no administration/);

  const engineer = admin.staff[1];
  const wrongBuild = executeAgentPlan({ summary: '', steps: [{ op: 'build', type: BuildingType.POLICE_STATION }] },
    target(engineer), { ...DEFAULT_AGENT_LIMITS, department: 'utilities', connectBuilt: false });
  assert.match(wrongBuild[0].detail, /is not utilities's to decide/);
});

test('a saved administration is read back, and junk is not', () => {
  const admin = createAdministration('saved');
  applyOfficeStep(admin, admin.mayor, { op: 'hire', title: 'Planner', department: 'planning' });
  assert.deepEqual(reviveAdministration(JSON.parse(JSON.stringify(admin))), admin);
  assert.equal(reviveAdministration({ mayor: { name: 'x' } }), null);
  assert.equal(reviveAdministration(null), null);
});
