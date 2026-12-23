import { AGENT_DEPARTMENTS, AGENT_TRAITS, openGoals, roster, type AgentPersona } from '@cityzen/shared';
import type { TownHalls, TownMessage } from '../agent/townHall.js';
import { describeStep } from './AgentPanel.js';

export interface CityChatHost {
  /** The town on screen, if the player runs it. */
  currentTown(): { id: string; name: string } | null;
  hasModel(): boolean;
  say(cityId: string, text: string): void;
  /** Carries out, or turns down, the plan proposed in a message. */
  settle(cityId: string, messageId: number, accept: boolean): void;
  openMayor(): void;
  /** Moves the camera to a cell of the town on screen. */
  show(x: number, z: number): void;
}

/** Bubble colours for the members of a town hall, by seat, readable on the panel's dark ground. */
const SEAT_COLOURS = ['#a7dfb8', '#f2c078', '#8fc7f0', '#e6a4d0', '#c9b8f5'];

/**
 * The town's group chat, docked at the side of the game: the mayor and staff think out loud
 * here on every turn, say what they did, and answer the player, who writes like anyone else.
 */
export class CityChatPanel {
  private readonly panel = document.createElement('aside');
  private readonly title: HTMLElement;
  private readonly people: HTMLElement;
  private readonly agenda: HTMLElement;
  private readonly list: HTMLElement;
  private readonly typing: HTMLElement;
  private readonly form: HTMLFormElement;
  private readonly input: HTMLTextAreaElement;
  private readonly hint: HTMLElement;
  private shownTown: string | null = null;
  private shownMessages = 0;
  private thinking: string | null = null;
  private unread = 0;

  constructor(
    parent: HTMLElement,
    private readonly halls: TownHalls,
    private readonly host: CityChatHost,
    private readonly events: { unread(count: number): void; shown(open: boolean): void },
  ) {
    this.panel.className = 'city-chat';
    this.panel.hidden = true;
    this.panel.setAttribute('aria-label', 'Town hall chat');
    this.panel.innerHTML = `
      <header>
        <div>
          <h2></h2>
          <p class="city-chat-people"></p>
        </div>
        <button type="button" class="hud-button hud-icon-button" aria-label="Close chat">×</button>
      </header>
      <details class="city-chat-agenda"><summary>Agenda</summary><ul></ul></details>
      <ol class="city-chat-messages" aria-live="polite"></ol>
      <p class="city-chat-typing" hidden></p>
      <p class="city-chat-hint" hidden>Nobody is in yet. <button type="button" class="city-chat-link">Load a model in AI mayor</button> to bring the town hall to life.</p>
      <form>
        <textarea rows="1" maxlength="400" aria-label="Message the town hall" placeholder="Message the town hall…"></textarea>
        <button type="submit" class="hud-button">Send</button>
      </form>`;
    this.title = this.panel.querySelector('h2')!;
    this.people = this.panel.querySelector('.city-chat-people')!;
    this.agenda = this.panel.querySelector('.city-chat-agenda')!;
    this.list = this.panel.querySelector('.city-chat-messages')!;
    this.typing = this.panel.querySelector('.city-chat-typing')!;
    this.hint = this.panel.querySelector('.city-chat-hint')!;
    this.form = this.panel.querySelector('form')!;
    this.input = this.panel.querySelector('textarea')!;

    this.panel.querySelector('header button')!.addEventListener('click', () => this.hide());
    this.hint.querySelector('button')!.addEventListener('click', () => this.host.openMayor());
    this.form.addEventListener('submit', event => {
      event.preventDefault();
      this.send();
    });
    this.input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        this.send();
      }
    });
    // Typing here must not reach the game's keyboard shortcuts.
    for (const type of ['keydown', 'keyup', 'keypress'] as const) {
      this.panel.addEventListener(type, event => {
        if (type === 'keydown' && event.key === 'Escape') this.hide();
        event.stopPropagation();
      });
    }
    this.list.addEventListener('click', event => {
      const place = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-show-x]');
      if (place) {
        this.host.show(Number(place.dataset.showX), Number(place.dataset.showZ));
        return;
      }
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-settle]');
      const town = this.host.currentTown();
      if (button && town) this.host.settle(town.id, Number(button.dataset.message), button.dataset.settle === 'yes');
    });
    this.halls.subscribe(cityId => {
      if (cityId !== this.host.currentTown()?.id) return;
      if (this.isVisible()) this.render();
      else this.countUnread();
    });
    parent.append(this.panel);
  }

  show(): void {
    this.panel.hidden = false;
    this.render();
    this.input.focus();
    this.events.shown(true);
  }

  hide(): void {
    this.panel.hidden = true;
    this.countUnread();
    this.events.shown(false);
  }

  toggle(): void {
    if (this.isVisible()) this.hide();
    else this.show();
  }

  isVisible(): boolean {
    return !this.panel.hidden;
  }

  /** The town on screen changed, or a model was loaded. */
  refresh(): void {
    if (this.isVisible()) this.render();
    else this.countUnread();
  }

  /** What someone in a town hall is doing right now, or null when nobody is. */
  setThinking(what: string | null): void {
    this.thinking = what;
    this.typing.hidden = !what;
    this.typing.textContent = what ?? '';
    if (what) this.list.scrollTop = this.list.scrollHeight;
    this.hint.hidden = this.host.hasModel() || !this.host.currentTown();
  }

  private send(): void {
    const town = this.host.currentTown();
    const text = this.input.value.trim();
    if (!town || !text) return;
    this.input.value = '';
    this.host.say(town.id, text);
  }

  /** Messages from the town hall that arrived while the chat was closed. */
  private countUnread(): void {
    const town = this.host.currentTown();
    const chat = town ? this.halls.chat(town.id) : [];
    if (town?.id !== this.shownTown) {
      this.shownTown = town?.id ?? null;
      this.shownMessages = chat.at(-1)?.id ?? 0;
    }
    const unread = chat.filter(message => message.id > this.shownMessages && message.from !== 'player').length;
    if (unread !== this.unread) this.events.unread(this.unread = unread);
  }

  private render(): void {
    const town = this.host.currentTown();
    this.form.hidden = !town;
    this.hint.hidden = this.host.hasModel() || !town;
    this.typing.hidden = !this.thinking;
    if (!town) {
      this.title.textContent = 'Town hall';
      this.people.textContent = 'Open one of your own towns to talk to its town hall.';
      this.agenda.hidden = true;
      this.list.replaceChildren();
      this.shownTown = null;
      return;
    }
    const admin = this.halls.administration(town.id);
    const members = roster(admin);
    const colour = (id: string) => SEAT_COLOURS[Math.max(0, members.findIndex(p => p.id === id)) % SEAT_COLOURS.length];
    this.title.textContent = `${town.name} town hall`;
    this.people.replaceChildren(...members.flatMap((member, i) => {
      const chip = document.createElement('span');
      chip.textContent = `${member.name.split(' ')[0]} · ${member.title}`;
      chip.style.color = colour(member.id);
      chip.title = describeMember(member);
      return i ? [', ', chip] : [chip];
    }), ', you');

    const goals = openGoals(admin);
    this.agenda.hidden = !goals.length;
    this.agenda.querySelector('summary')!.textContent = `Agenda · ${goals.length} goal${goals.length === 1 ? '' : 's'}`;
    this.agenda.querySelector('ul')!.replaceChildren(...goals.map(goal => {
      const item = document.createElement('li');
      item.textContent = `${goal.text} (${members.find(p => p.id === goal.owner)?.name.split(' ')[0] ?? 'Mayor'})`;
      return item;
    }));

    const chat = this.halls.chat(town.id);
    const atEnd = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 60 || town.id !== this.shownTown;
    this.list.replaceChildren(...(chat.length ? chat.map(message => this.bubble(message, colour(message.from))) : [this.empty(admin.mayor)]));
    if (atEnd) this.list.scrollTop = this.list.scrollHeight;
    this.shownTown = town.id;
    this.shownMessages = chat.at(-1)?.id ?? 0;
    if (this.unread) this.events.unread(this.unread = 0);
  }

  private empty(mayor: AgentPersona): HTMLElement {
    const item = document.createElement('li');
    item.className = 'city-chat-notice';
    item.textContent = `${mayor.name} is the mayor here. Say what you want for the town, or turn on Autopilot in AI mayor and watch the town hall work.`;
    return item;
  }

  private bubble(message: TownMessage, colour: string): HTMLElement {
    const item = document.createElement('li');
    if (message.from === 'system') {
      item.className = 'city-chat-notice';
      item.textContent = message.text;
      return item;
    }
    const mine = message.from === 'player';
    item.className = mine ? 'city-chat-bubble city-chat-mine' : 'city-chat-bubble';
    if (!mine) {
      const who = document.createElement('strong');
      who.textContent = message.name;
      who.style.color = colour;
      const role = document.createElement('small');
      role.textContent = message.title ?? '';
      who.append(' ', role);
      item.append(who);
    }
    const text = document.createElement('p');
    text.textContent = message.text;
    item.append(text);
    if (message.pending) {
      const plan = document.createElement('ul');
      plan.className = 'city-chat-steps';
      plan.append(...message.pending.steps.filter(step => step.op !== 'wait').map(step => {
        const line = document.createElement('li');
        line.textContent = describeStep(step);
        return line;
      }));
      const actions = document.createElement('div');
      actions.className = 'city-chat-actions';
      for (const [label, settle] of [['Go ahead', 'yes'], ['Not now', 'no']] as const) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'hud-button';
        button.textContent = label;
        button.dataset.settle = settle;
        button.dataset.message = String(message.id);
        actions.append(button);
      }
      item.append(plan, actions);
    }
    if (message.results?.length) {
      const done = document.createElement('ul');
      done.className = 'city-chat-steps';
      done.append(...message.results.map(result => {
        const line = document.createElement('li');
        line.className = result.ok ? 'city-chat-ok' : 'city-chat-failed';
        line.textContent = result.text;
        if (result.places?.length) {
          // One button a place found, to look at it on the map.
          const places = document.createElement('div');
          places.className = 'city-chat-places';
          const label = document.createElement('span');
          label.textContent = 'Show on map:';
          places.append(label);
          const names = new Set(result.places.map(place => place.name));
          for (const { name, at } of result.places) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'city-chat-place';
            button.dataset.showX = String(at.x);
            button.dataset.showZ = String(at.z);
            button.textContent = `${names.size > 1 ? `${name} ` : ''}(${at.x},${at.z})`;
            button.title = `Show this ${name.toLowerCase()} on the map`;
            places.append(button);
          }
          line.append(places);
        }
        return line;
      }));
      item.append(done);
    }
    const time = document.createElement('time');
    time.textContent = new Date(message.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    item.append(time);
    return item;
  }
}

/** Who a member is, for the hover text on their name. */
function describeMember(member: AgentPersona): string {
  const traits = member.traits.map(id => AGENT_TRAITS.find(trait => trait.id === id)?.label ?? id).join(', ');
  const department = member.department ? `${AGENT_DEPARTMENTS[member.department].label}: ${AGENT_DEPARTMENTS[member.department].does}. ` : '';
  return `${member.name}, ${member.title}. ${department}${traits}; ${member.voice}.${member.brief ? ` Brief: ${member.brief}` : ''}`;
}
