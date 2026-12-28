import type { CityState } from '../types/city.js';
import {
  AGENT_DEPARTMENTS, MAX_AGENT_GOALS, MAX_AGENT_STAFF, agentBriefing, agentSystemPrompt,
  type AgentContext, type AgentDepartment, type AgentMode, type AgentOfficeStep, type AgentSeat,
} from './agentPlan.js';
import type { MaintenancePlan } from './autoMaintain.js';

/*
 * A town's AI administration: a mayor with a character of its own, the staff it hires, the
 * long-term goals they work towards, and what each remembers between turns. Every member is
 * the same language model given a different seat: who it is, what it may do, what it was
 * thinking last time. Pure data and text, so it can be saved with the town and tested.
 */

/** A leaning that colours every decision a member makes. */
export interface AgentTrait {
  id: string;
  label: string;
  /** How it tells on their decisions, in the second person, for the model. */
  prompt: string;
}

export const AGENT_TRAITS: readonly AgentTrait[] = [
  { id: 'frugal', label: 'Frugal', prompt: 'You hate waste: you take the cheapest fix that works and like a cash reserve.' },
  { id: 'bold', label: 'Bold', prompt: 'You think big: when the money is there you prefer one decisive move to several timid ones.' },
  { id: 'green', label: 'Green', prompt: 'You care about clean air: you choose wind, solar and parks, and avoid coal.' },
  { id: 'cautious', label: 'Cautious', prompt: 'You move carefully: one or two steps a turn, and never a risk to the budget.' },
  { id: 'populist', label: 'Populist', prompt: 'You want residents happy: low taxes and visible services come first.' },
  { id: 'technocrat', label: 'Technocrat', prompt: 'You trust the numbers: you act only on what the report shows, and you quote its figures.' },
  { id: 'builder', label: 'Builder', prompt: 'You love construction: new streets and districts are what you are proudest of.' },
  { id: 'dutiful', label: 'Dutiful', prompt: 'You finish what is started: open goals and broken services bother you more than new ideas excite you.' },
];

const VOICES = [
  'blunt and brief', 'warm and chatty', 'dry and wry', 'formal and precise', 'upbeat and eager', 'gruff but fair',
  'calm and thoughtful', 'impatient and energetic',
] as const;

const GIVEN_NAMES = [
  'Ada', 'Bruno', 'Chiara', 'Dov', 'Elif', 'Farid', 'Greta', 'Hiro', 'Ines', 'Jonas', 'Keiko', 'Lior',
  'Mina', 'Noor', 'Otto', 'Priya', 'Quentin', 'Rosa', 'Sven', 'Tamar', 'Uma', 'Viktor', 'Wanjiru', 'Yusuf',
] as const;
const FAMILY_NAMES = [
  'Abbas', 'Bergstrom', 'Castillo', 'Dubois', 'Eze', 'Fontaine', 'Goldberg', 'Haddad', 'Ivanova', 'Jensen', 'Kowalski', 'Lindqvist',
  'Moreau', 'Nakamura', 'Okafor', 'Petrov', 'Quispe', 'Rossi', 'Sato', 'Tanaka', 'Usman', 'Vargas', 'Weiss', 'Zhou',
] as const;

/** One member of an administration: the mayor (no department) or someone the mayor hired. */
export interface AgentPersona {
  /** "mayor", or "s1", "s2"… in the order of hiring. */
  id: string;
  name: string;
  title: string;
  department: AgentDepartment | null;
  /** Ids from `AGENT_TRAITS`. */
  traits: string[];
  voice: string;
  /** What the mayor hired them to do. */
  brief?: string;
  /** What they asked to be reminded of, oldest first. */
  notes: string[];
}

export interface AgentGoal {
  /** "g1", "g2"… */
  id: string;
  text: string;
  /** A persona id. */
  owner: string;
  /** The administration's turn when it was set. */
  setAt: number;
  closed?: 'done' | 'dropped';
}

export interface Administration {
  mayor: AgentPersona;
  staff: AgentPersona[];
  goals: AgentGoal[];
  /** Turns taken so far, by anyone. */
  turn: number;
  /** What every character in it is drawn from. */
  seed: string;
  /** Numbers the next hire and the next goal. */
  hires: number;
  goalsSet: number;
}

/** Notes a member keeps: enough to carry a thread, short enough for a small model's context. */
const MAX_NOTES = 3;
/** Closed goals kept on the agenda so the model sees what was achieved. */
const MAX_CLOSED_GOALS = 3;

/** A repeatable stream of numbers in [0, 1) from a string: the same town always gets the same people. */
function random(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawPersona(seed: string, id: string, title: string, department: AgentDepartment | null, taken: readonly AgentPersona[]): AgentPersona {
  const next = random(`${seed}:${id}`);
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)];
  let name = '';
  // No two people in one town hall share a name.
  for (let tries = 0; tries < 20 && (!name || taken.some(p => p.name === name)); tries++) name = `${pick(GIVEN_NAMES)} ${pick(FAMILY_NAMES)}`;
  const first = pick(AGENT_TRAITS);
  const second = pick(AGENT_TRAITS.filter(t => t !== first && !(first.id === 'bold' && t.id === 'cautious') && !(first.id === 'cautious' && t.id === 'bold')));
  return { id, name, title, department, traits: [first.id, second.id], voice: pick(VOICES), notes: [] };
}

/** A new administration for a town: a mayor whose character comes from `seed`, no staff, no goals. */
export function createAdministration(seed: string): Administration {
  return { mayor: drawPersona(seed, 'mayor', 'Mayor', null, []), staff: [], goals: [], turn: 0, seed, hires: 0, goalsSet: 0 };
}

/** Everyone in it, the mayor first. */
export function roster(admin: Administration): AgentPersona[] {
  return [admin.mayor, ...admin.staff];
}

export function findPersona(admin: Administration, id: string): AgentPersona | undefined {
  return roster(admin).find(p => p.id === id);
}

/** Whose turn it is: the mayor, then each member of staff, round and round. */
export function nextSpeaker(admin: Administration): AgentPersona {
  const all = roster(admin);
  return all[admin.turn % all.length];
}

/**
 * Who a chat message is for: the first member it names (by given name, full name, title or
 * "@id"), else nobody in particular, which the mayor answers.
 */
export function addressedPersona(admin: Administration, text: string): AgentPersona {
  const said = text.toLowerCase();
  const mentions = (word: string) => new RegExp(`(^|[^a-z0-9])@?${word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(said);
  return roster(admin).find(p => mentions(p.name) || mentions(p.name.split(' ')[0]) || mentions(p.title) || mentions(p.id)) ?? admin.mayor;
}

export function openGoals(admin: Administration): AgentGoal[] {
  return admin.goals.filter(goal => !goal.closed);
}

/** Carries out a goal or staffing step for `by`. Changes `admin` in place. */
export function applyOfficeStep(admin: Administration, by: AgentPersona, step: AgentOfficeStep): { ok: boolean; detail: string } {
  const refuse = (detail: string) => ({ ok: false, detail });
  const isMayor = by.id === admin.mayor.id;
  switch (step.op) {
    case 'goal': {
      if (!isMayor) return refuse('Only the mayor sets goals');
      if (openGoals(admin).length >= MAX_AGENT_GOALS) return refuse(`The agenda is full at ${MAX_AGENT_GOALS} open goals: close one first`);
      if (openGoals(admin).some(goal => goal.text.toLowerCase() === step.goal.toLowerCase())) return refuse('That goal is already on the agenda');
      const owner = (step.owner && findPersona(admin, step.owner)) || admin.mayor;
      const goal: AgentGoal = { id: `g${++admin.goalsSet}`, text: step.goal, owner: owner.id, setAt: admin.turn };
      admin.goals.push(goal);
      return { ok: true, detail: `New goal ${goal.id} for ${owner.name}: ${goal.text}` };
    }
    case 'closeGoal': {
      const goal = openGoals(admin).find(g => g.id === step.goalId);
      if (!goal) return refuse(`No open goal ${step.goalId}`);
      if (!isMayor && goal.owner !== by.id) return refuse(`Goal ${goal.id} is not ${by.name}'s to close`);
      goal.closed = step.outcome;
      const closed = admin.goals.filter(g => g.closed);
      // The oldest closed goals drop off the agenda.
      admin.goals = admin.goals.filter(g => !g.closed || closed.indexOf(g) >= closed.length - MAX_CLOSED_GOALS);
      return { ok: true, detail: `Goal ${goal.id} ${step.outcome === 'done' ? 'achieved' : 'dropped'}: ${goal.text}` };
    }
    case 'hire': {
      if (!isMayor) return refuse('Only the mayor hires');
      if (admin.staff.length >= MAX_AGENT_STAFF) return refuse(`The town hall is full at ${MAX_AGENT_STAFF} staff: dismiss someone first`);
      if (admin.staff.some(p => p.title.toLowerCase() === step.title.toLowerCase())) return refuse(`There is already a ${step.title}`);
      const hired = drawPersona(admin.seed, `s${++admin.hires}`, step.title, step.department, roster(admin));
      if (step.brief) hired.brief = step.brief;
      admin.staff.push(hired);
      return { ok: true, detail: `Hired ${hired.name} as ${hired.title} (${AGENT_DEPARTMENTS[step.department].label.toLowerCase()})` };
    }
    case 'dismiss': {
      const leaving = admin.staff.find(p => p.id === step.staffId);
      if (!isMayor || !leaving) return refuse(isMayor ? `No member of staff ${step.staffId}` : 'Only the mayor dismisses');
      admin.staff = admin.staff.filter(p => p !== leaving);
      // Their goals go back to the mayor rather than being forgotten.
      for (const goal of openGoals(admin)) if (goal.owner === leaving.id) goal.owner = admin.mayor.id;
      return { ok: true, detail: `${leaving.name}, ${leaving.title}, was let go` };
    }
  }
}

/** Ends `by`'s turn: the next member speaks next, and `note` is kept for `by`'s next one. */
export function endTurn(admin: Administration, by: AgentPersona, note?: string): void {
  admin.turn++;
  const member = findPersona(admin, by.id);
  if (member && note && member.notes.at(-1) !== note) member.notes = [...member.notes, note].slice(-MAX_NOTES);
}

function character(persona: AgentPersona): string {
  const traits = persona.traits.flatMap(id => AGENT_TRAITS.find(t => t.id === id)?.prompt ?? []);
  return `${traits.join(' ')} Your manner is ${persona.voice}.`;
}

/** The seat `persona` takes in `town`: who the model is told it is, and what it may do. */
export function personaSeat(admin: Administration, persona: AgentPersona, town: string): AgentSeat {
  if (!persona.department) {
    return {
      intro: `You are ${persona.name}, the mayor of ${town} in CityZen, a city-building game. ${character(persona)}
You lead the town's administration: you set long-term goals, hire staff to own parts of the work, and act yourself. Each turn you read a report on the town and answer with a short plan of commands.`,
    };
  }
  const department = AGENT_DEPARTMENTS[persona.department];
  return {
    department: persona.department,
    intro: `You are ${persona.name}, ${persona.title} of ${town} in CityZen, a city-building game, working for Mayor ${admin.mayor.name}. ${character(persona)}
Your department is ${department.label.toLowerCase()}: ${department.does}.${persona.brief ? ` The mayor's brief to you: ${persona.brief}` : ''} Each turn you read a report on the town and answer with a short plan of commands.`,
  };
}

/** A line of the town's group chat, as the model reads it. */
export interface AgentChatLine {
  from: string;
  text: string;
}

/** Chat lines a prompt carries, and the most of each: recent talk, not the archive. */
const CHAT_LINES = 8;
const CHAT_LINE_LENGTH = 220;

/** The town hall as `persona` sees it: who is in it, the agenda, their own notes and the recent talk. */
export function administrationBriefing(admin: Administration, persona: AgentPersona, chat: readonly AgentChatLine[] = []): string {
  const lines = [`TOWN HALL (turn ${admin.turn + 1})`];
  for (const member of roster(admin)) {
    const role = member.department ? `${member.title} [${member.department}]` : member.title;
    lines.push(`- ${member.id}: ${member.name}, ${role}${member.id === persona.id ? ' (you)' : ''}${member.brief ? `: ${member.brief}` : ''}`);
  }
  lines.push('', 'AGENDA');
  const name = (id: string) => id === persona.id ? 'yours' : findPersona(admin, id)?.name ?? 'nobody';
  for (const goal of admin.goals) {
    const age = admin.turn - goal.setAt;
    lines.push(`- ${goal.id} (${name(goal.owner)}, ${goal.closed ?? `open for ${age} turn${age === 1 ? '' : 's'}`}): ${goal.text}`);
  }
  if (!admin.goals.length) lines.push(persona.department ? '- no goals yet: follow your brief' : '- empty: set goals with "goal"');
  if (persona.notes.length) lines.push('', 'YOUR NOTES from earlier turns', ...persona.notes.map(note => `- ${note}`));
  if (chat.length) {
    lines.push('', 'GROUP CHAT (latest last)');
    for (const { from, text } of chat.slice(-CHAT_LINES)) lines.push(`- ${from}: ${text.replace(/\s+/g, ' ').slice(0, CHAT_LINE_LENGTH)}`);
  }
  return lines.join('\n');
}

/** The town hall's own report for the player: who works there, on what, and the agenda. */
export function administrationReport(admin: Administration): string {
  const people = roster(admin).map(member => `${member.name} (${member.title}${member.department ? `, ${AGENT_DEPARTMENTS[member.department].label.toLowerCase()}` : ''})`);
  const goals = admin.goals.map(goal => `${goal.id} ${goal.text} [${goal.closed ?? 'open'}, ${findPersona(admin, goal.owner)?.name ?? 'nobody'}]`);
  const notes = roster(admin).flatMap(member => member.notes.length ? [`${member.name.split(' ')[0]}: ${member.notes.at(-1)}`] : []);
  return `Town hall after ${admin.turn} turn${admin.turn === 1 ? '' : 's'}: ${people.join(', ')}. Agenda: ${goals.length ? goals.join('; ') : 'no goals yet'}.${notes.length ? ` Latest notes: ${notes.join('; ')}.` : ''}`;
}

/** The whole conversation for one member's turn. `instructions` is the player's standing goal, in their words. */
export function staffMessages(
  city: CityState, mode: AgentMode, instructions: string, survey: MaintenancePlan | null | undefined, context: AgentContext,
  admin: Administration, persona: AgentPersona, chat: readonly AgentChatLine[] = [],
): Array<{ role: 'system' | 'user'; content: string }> {
  const goal = instructions.trim() || 'Keep the town growing, served and solvent.';
  return [
    { role: 'system', content: agentSystemPrompt(mode, { ...context, era: city, seat: personaSeat(admin, persona, city.name) }) },
    {
      role: 'user',
      content: `PLAYER'S INSTRUCTIONS:\n${goal}\n\n${administrationBriefing(admin, persona, chat)}\n\nREPORT:\n${agentBriefing(city, survey)}\n\nAnswer with the JSON plan.`,
    },
  ];
}

/** Reads a saved administration back, or null when it is not one. */
export function reviveAdministration(value: unknown): Administration | null {
  const admin = value as Partial<Administration> | null;
  const isPersona = (p: unknown): p is AgentPersona => {
    const persona = p as Partial<AgentPersona> | null;
    return !!persona && typeof persona.id === 'string' && typeof persona.name === 'string' && typeof persona.title === 'string'
      && Array.isArray(persona.traits) && Array.isArray(persona.notes);
  };
  if (!admin || typeof admin !== 'object' || !isPersona(admin.mayor) || !Array.isArray(admin.staff) || !admin.staff.every(isPersona)
    || !Array.isArray(admin.goals) || typeof admin.seed !== 'string') return null;
  return {
    mayor: admin.mayor, staff: admin.staff.slice(0, MAX_AGENT_STAFF), goals: admin.goals, seed: admin.seed,
    turn: Number(admin.turn) || 0, hires: Number(admin.hires) || admin.staff.length, goalsSet: Number(admin.goalsSet) || admin.goals.length,
  };
}
