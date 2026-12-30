import { AGENT_DEPARTMENTS, AGENT_TRAITS, openGoals, roster, type AgentPersona } from '@cityzen/shared';
import type { TownHalls, TownMessage } from '../agent/townHall.js';
import { describeStep } from './AgentPanel.js';
import { SECONDARY_ART_ICONS } from './secondaryToolbarIcons.js';
import { MODERN_SERVICE_ICONS } from './modernToolbarIcons.js';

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

/** Reuse the formatter instead of constructing one for every bubble in the history. */
const messageTime = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
/** Bubble colours for the members of a town hall, by seat. */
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
  private readonly status: HTMLElement;
  private readonly latest: HTMLButtonElement;
  private readonly unsubscribe: () => void;
  private readonly bubbles = new Map<number, { node: HTMLElement; signature: string }>();
  private readonly settling = new Set<string>();
  private renderFrame = 0;
  private disposed = false;
  private renderedTown: string | null = null;
  private peopleSignature = '';
  private agendaSignature = '';
  private lastRenderedMessage = 0;
  private newMessages = 0;
  private followNext = false;
  private feedback: string | null = null;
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
    this.panel.className = 'city-chat city-chat-game';
    this.panel.hidden = true;
    this.panel.setAttribute('aria-label', 'Town hall chat');
    this.panel.innerHTML = `
      <header>
        <img class="city-chat-crest" src="${SECONDARY_ART_ICONS.townChat}" alt="" />
        <div class="city-chat-heading"><span>Officially unofficial</span><h2></h2></div>
        <button type="button" class="hud-button city-chat-mayor" aria-label="Open AI mayor" title="Open AI mayor"><img src="${SECONDARY_ART_ICONS.aiMayor}" alt="" /></button>
        <button type="button" class="hud-button city-chat-close" aria-label="Close chat">×</button>
      </header>
      <p class="city-chat-people" aria-label="Town hall members"></p>
      <details class="city-chat-agenda"><summary>Agenda · No goals yet</summary><ul></ul></details>
      <div class="city-chat-stream">
        <ol class="city-chat-messages" aria-live="polite" aria-relevant="additions text" tabindex="0" aria-label="Town hall messages"></ol>
        <button type="button" class="city-chat-latest" hidden></button>
      </div>
      <div class="city-chat-status">
        <p class="city-chat-typing" role="status" hidden></p>
        <p class="city-chat-hint" hidden>Nobody is in yet. <button type="button" class="city-chat-link">Load a model in AI mayor</button> to bring the town hall to life.</p>
        <p class="city-chat-ready" role="status">The floor is yours. Make it interesting.</p>
      </div>
      <form>
        <div class="city-chat-compose">
          <textarea rows="2" maxlength="400" aria-label="Message the town hall" placeholder="A bright idea? A strongly worded opinion?"></textarea>
          <button type="submit" class="hud-button">Send <span aria-hidden="true">↗</span></button>
        </div>
        <small>Enter to send · Shift + Enter for a new line</small>
      </form>`;
    this.title = this.panel.querySelector('h2')!;
    this.people = this.panel.querySelector('.city-chat-people')!;
    this.agenda = this.panel.querySelector('.city-chat-agenda')!;
    this.list = this.panel.querySelector('.city-chat-messages')!;
    this.typing = this.panel.querySelector('.city-chat-typing')!;
    this.hint = this.panel.querySelector('.city-chat-hint')!;
    this.status = this.panel.querySelector('.city-chat-ready')!;
    this.latest = this.panel.querySelector('.city-chat-latest')!;
    this.form = this.panel.querySelector('form')!;
    this.input = this.panel.querySelector('textarea')!;

    this.panel.querySelector('.city-chat-close')!.addEventListener('click', () => this.hide());
    this.panel.querySelector('.city-chat-mayor')!.addEventListener('click', () => this.host.openMayor());
    this.latest.addEventListener('click', () => this.scrollToLatest());
    this.list.addEventListener('scroll', () => {
      if (this.atEnd()) { this.newMessages = 0; this.updateLatest(); }
    }, { passive: true });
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
        if (this.renderedTown !== this.host.currentTown()?.id) return;
        this.host.show(Number(place.dataset.showX), Number(place.dataset.showZ));
        return;
      }
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-settle]');
      const town = this.host.currentTown();
      if (button && town && button.dataset.town === town.id) void this.settle(town.id, Number(button.dataset.message), button.dataset.settle === 'yes');
    });
    this.unsubscribe = this.halls.subscribe(cityId => {
      if (cityId !== this.host.currentTown()?.id) return;
      if (this.isVisible()) this.queueRender();
      else this.countUnread();
    });
    parent.append(this.panel);
  }

  show(): void {
    this.panel.hidden = false;
    this.render();
    if (!this.input.disabled) this.input.focus({ preventScroll: true });
    this.events.shown(true);
  }

  hide(): void {
    cancelAnimationFrame(this.renderFrame);
    this.renderFrame = 0;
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
    if (this.isVisible()) this.queueRender();
    else this.countUnread();
  }

  /** What someone in a town hall is doing right now, or null when nobody is. */
  setThinking(what: string | null): void {
    this.thinking = what;
    this.feedback = null;
    this.renderStatus();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.renderFrame);
    this.unsubscribe();
    this.panel.remove();
  }

  private queueRender(): void {
    if (this.renderFrame || this.disposed) return;
    this.renderFrame = requestAnimationFrame(() => {
      this.renderFrame = 0;
      if (this.isVisible()) this.render();
    });
  }

  private atEnd(): boolean {
    return this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 40;
  }

  private scrollToLatest(): void {
    this.list.scrollTop = this.list.scrollHeight;
    this.newMessages = 0;
    this.updateLatest();
  }

  private updateLatest(): void {
    this.latest.hidden = !this.newMessages;
    this.latest.textContent = `${this.newMessages} new ${this.newMessages === 1 ? 'message' : 'messages'} ↓`;
  }

  private renderStatus(): void {
    const town = this.host.currentTown();
    const model = this.host.hasModel();
    this.hint.hidden = model || !town || !!this.feedback;
    this.typing.hidden = !this.thinking || !town || !model || !!this.feedback;
    this.typing.textContent = this.thinking ?? '';
    this.status.hidden = !this.hint.hidden || !this.typing.hidden;
    this.status.textContent = this.feedback ?? (town ? 'The floor is yours. Make it interesting.' : 'Open one of your own towns to join the conversation.');
    this.status.classList.toggle('city-chat-failed', !!this.feedback);
  }

  private send(): void {
    const town = this.host.currentTown();
    const text = this.input.value.trim();
    if (!town || !text) return;
    // Sending is an explicit move back to the live conversation; incoming messages are not.
    this.followNext = true;
    this.feedback = null;
    this.input.value = '';
    this.host.say(town.id, text);
  }

  /** Paint feedback before applying a plan; guard repeated approvals and stale town buttons. */
  private async settle(cityId: string, messageId: number, accept: boolean): Promise<void> {
    const key = `${cityId}:${messageId}`;
    if (this.settling.has(key) || !this.halls.chat(cityId).some(message => message.id === messageId && message.pending)) return;
    this.settling.add(key);
    this.feedback = null;
    this.render();
    await new Promise(resolve => setTimeout(resolve, 30));
    try {
      if (this.disposed || this.host.currentTown()?.id !== cityId) return;
      if (this.halls.chat(cityId).some(message => message.id === messageId && message.pending)) this.host.settle(cityId, messageId, accept);
    } catch (error) {
      this.feedback = `The plan could not be ${accept ? 'applied' : 'declined'}: ${(error as Error).message}`;
    } finally {
      this.settling.delete(key);
      if (!this.disposed && this.isVisible()) this.queueRender();
    }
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
    const changedTown = (town?.id ?? null) !== this.renderedTown;
    if (changedTown) {
      this.bubbles.clear();
      this.peopleSignature = '';
      this.agendaSignature = '';
      this.lastRenderedMessage = 0;
      this.newMessages = 0;
      this.feedback = null;
      this.input.value = '';
      this.list.replaceChildren();
      this.renderedTown = town?.id ?? null;
    }
    this.input.disabled = !town;
    this.form.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled = !town;
    this.renderStatus();
    if (!town) {
      this.title.textContent = 'Town hall';
      this.people.textContent = 'A town hall needs a town. Yours, preferably.';
      this.agenda.querySelector('summary')!.textContent = 'Agenda · No town selected';
      this.agenda.querySelector('ul')!.replaceChildren();
      if (!this.list.childElementCount) {
        const notice = document.createElement('li');
        notice.className = 'city-chat-notice city-chat-welcome';
        notice.textContent = 'Your next big idea deserves a town hall. Open one of your towns to get talking.';
        this.list.append(notice);
      }
      this.shownTown = null;
      this.updateLatest();
      return;
    }
    const admin = this.halls.administration(town.id);
    const members = roster(admin);
    const colour = (id: string) => SEAT_COLOURS[Math.max(0, members.findIndex(p => p.id === id)) % SEAT_COLOURS.length];
    const heading = `${town.name} town hall`;
    if (this.title.textContent !== heading) this.title.textContent = heading;
    this.title.title = heading;
    const peopleSignature = JSON.stringify(members.map(({ id, name, title, traits, voice, brief, department }) => ({ id, name, title, traits, voice, brief, department })));
    if (peopleSignature !== this.peopleSignature) {
      this.peopleSignature = peopleSignature;
      const scrollLeft = this.people.scrollLeft;
      this.people.replaceChildren(...members.flatMap((member, i) => {
        const chip = document.createElement('span');
        const image = document.createElement('img');
        image.src = member.department === 'finance' ? SECONDARY_ART_ICONS.finance
          : member.id === admin.mayor.id ? SECONDARY_ART_ICONS.aiMayor : MODERN_SERVICE_ICONS.government;
        image.alt = '';
        chip.append(image, `${member.name.split(' ')[0]} · ${member.title}`);
        chip.style.color = colour(member.id);
        chip.title = describeMember(member);
        return i ? [', ', chip] : [chip];
      }), ', you');
      this.people.scrollLeft = scrollLeft;
    }

    const goals = openGoals(admin);
    const agendaSignature = JSON.stringify([goals, members.map(({ id, name }) => [id, name])]);
    if (agendaSignature !== this.agendaSignature) {
      this.agendaSignature = agendaSignature;
      this.agenda.querySelector('summary')!.textContent = goals.length ? `Agenda · ${goals.length} goal${goals.length === 1 ? '' : 's'}` : 'Agenda · No goals yet';
      const list = this.agenda.querySelector('ul')!;
      const scrollTop = list.scrollTop;
      list.replaceChildren(...goals.map(goal => {
        const item = document.createElement('li');
        item.textContent = `${goal.text} (${members.find(p => p.id === goal.owner)?.name.split(' ')[0] ?? 'Mayor'})`;
        return item;
      }));
      if (!goals.length) {
        const item = document.createElement('li');
        item.textContent = 'No goals on the agenda. Ambition is taking a coffee break.';
        list.append(item);
      }
      list.scrollTop = scrollTop;
    }

    const chat = this.halls.chat(town.id);
    const atEnd = changedTown || this.followNext || this.atEnd();
    const oldScroll = this.list.scrollTop;
    const listTop = this.list.getBoundingClientRect().top;
    const anchor = !atEnd ? [...this.list.children].find(node => node.getBoundingClientRect().bottom > listTop) as HTMLElement | undefined : undefined;
    const anchorId = anchor ? Number(anchor.dataset.messageId) : null;
    const anchorTop = anchor?.getBoundingClientRect().top ?? 0;
    const focused = document.activeElement as HTMLElement | null;
    const focusedMessage = focused?.closest<HTMLElement>('[data-message-id]')?.dataset.messageId;
    const focusedSettle = focused?.dataset.settle;
    const ids = new Set(chat.map(message => message.id));
    for (const [id, entry] of this.bubbles) {
      if (!ids.has(id)) { entry.node.remove(); this.bubbles.delete(id); }
    }
    if (chat.length) this.list.querySelector('.city-chat-welcome')?.remove();
    if (!chat.length) {
      if (!this.list.childElementCount) this.list.append(this.empty(admin.mayor));
    } else {
      for (const message of chat) {
        const signature = JSON.stringify([message, colour(message.from), this.settling.has(`${town.id}:${message.id}`)]);
        const old = this.bubbles.get(message.id);
        if (old?.signature === signature) continue;
        const node = this.bubble(message, colour(message.from), town.id);
        node.dataset.messageId = String(message.id);
        if (old) old.node.replaceWith(node);
        else this.list.append(node);
        this.bubbles.set(message.id, { signature, node });
      }
    }
    if (focusedMessage && !focused?.isConnected) {
      const replacement = this.bubbles.get(Number(focusedMessage))?.node.querySelector<HTMLButtonElement>(`[data-settle="${focusedSettle === 'no' ? 'no' : 'yes'}"]`);
      if (replacement && !replacement.disabled) replacement.focus({ preventScroll: true });
      else this.input.focus({ preventScroll: true });
    }
    if (atEnd) this.scrollToLatest();
    else {
      const kept = anchorId === null ? null : this.bubbles.get(anchorId)?.node;
      this.list.scrollTop = kept ? oldScroll + kept.getBoundingClientRect().top - anchorTop : oldScroll;
      this.newMessages += chat.filter(message => message.id > this.lastRenderedMessage).length;
      this.updateLatest();
    }
    this.followNext = false;
    this.lastRenderedMessage = chat.at(-1)?.id ?? 0;
    this.shownTown = town.id;
    this.shownMessages = this.lastRenderedMessage;
    if (this.unread) this.events.unread(this.unread = 0);
  }

  private empty(mayor: AgentPersona): HTMLElement {
    const item = document.createElement('li');
    item.className = 'city-chat-notice city-chat-welcome';
    const image = document.createElement('img');
    image.src = SECONDARY_ART_ICONS.townChat;
    image.alt = '';
    const heading = document.createElement('strong');
    heading.textContent = 'Big ideas. Small-town gossip.';
    const note = document.createElement('p');
    note.textContent = `${mayor.name} is the mayor here. Say what you want for the town, or turn on Autopilot in AI mayor and watch the town hall work.`;
    item.append(image, heading, note);
    return item;
  }

  private bubble(message: TownMessage, colour: string, cityId: string): HTMLElement {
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
      const image = document.createElement('img');
      image.src = message.title === 'Mayor' ? SECONDARY_ART_ICONS.aiMayor : MODERN_SERVICE_ICONS.government;
      image.alt = '';
      who.append(image, message.name);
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
        button.dataset.town = cityId;
        button.disabled = this.settling.has(`${cityId}:${message.id}`);
        if (button.disabled && settle === 'yes') button.textContent = 'Working…';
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
    time.textContent = messageTime.format(message.at);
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
