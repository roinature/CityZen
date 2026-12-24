import type { GameMessage } from '@cityzen/shared';

/** Compact inbox for alerts after their toast has disappeared. */
export class MessageHistory {
  private root = document.createElement('div');
  private toggle = document.createElement('button');
  private panel = document.createElement('section');
  private list = document.createElement('div');
  private toastsBtn = document.createElement('button');
  private open = false;
  private toastsEnabled = true;
  private messages: GameMessage[] = [];
  private dirty = true;

  constructor(
    parent: HTMLElement,
    private onRead: (message: GameMessage) => void,
    private onReadAll: () => void,
    private onToggleToasts?: (enabled: boolean) => void,
  ) {
    this.root.className = 'message-history';
    this.toggle.className = 'message-history-toggle';
    this.toggle.type = 'button';
    this.toggle.setAttribute('aria-expanded', 'false');
    this.toggle.setAttribute('aria-controls', 'message-history-panel');
    this.panel.id = 'message-history-panel';
    this.panel.className = 'message-history-panel';
    this.panel.setAttribute('aria-label', 'Alert history');
    this.panel.hidden = true;
    const header = document.createElement('div');
    header.className = 'message-history-header';
    const title = document.createElement('strong');
    title.textContent = 'Alerts';
    this.toastsBtn.type = 'button';
    this.toastsBtn.title = 'Toggle pop-up event toasts (alerts stay in this inbox)';
    this.toastsBtn.addEventListener('click', () => {
      this.setToastsEnabled(!this.toastsEnabled);
      this.onToggleToasts?.(this.toastsEnabled);
    });
    this.setToastsEnabled(true);
    const readAll = document.createElement('button');
    readAll.type = 'button';
    readAll.textContent = 'Mark all read';
    readAll.addEventListener('click', () => this.onReadAll());
    header.append(title, this.toastsBtn, readAll);
    this.list.className = 'message-history-list';
    this.panel.append(header, this.list);
    this.root.append(this.toggle, this.panel);
    parent.append(this.root);
    this.toggle.addEventListener('click', () => this.setOpen(!this.open));
    document.addEventListener('pointerdown', (event) => {
      if (this.open && !this.root.contains(event.target as Node)) this.setOpen(false);
    });
    window.addEventListener('keydown', (event) => {
      if (this.open && event.key === 'Escape') {
        event.stopImmediatePropagation();
        this.setOpen(false);
        this.toggle.focus();
      }
    }, true);
    this.update([]);
  }

  setToastsEnabled(enabled: boolean): void {
    this.toastsEnabled = enabled;
    this.toastsBtn.textContent = enabled ? 'Toasts: On' : 'Toasts: Off';
    this.toastsBtn.setAttribute('aria-pressed', String(enabled));
  }

  private setOpen(open: boolean): void {
    this.open = open;
    this.panel.hidden = !open;
    this.toggle.setAttribute('aria-expanded', String(open));
    if (open && this.dirty) this.renderList();
  }

  update(messages: GameMessage[]): void {
    this.messages = messages;
    const unread = messages.filter(message => !message.isRead).length;
    this.toggle.textContent = unread ? `Alerts · ${unread}` : 'Alerts';
    this.toggle.setAttribute('aria-label', `Alerts, ${unread} unread`);
    this.toggle.classList.toggle('has-unread', unread > 0);
    if (this.open) this.renderList();
    else this.dirty = true;
  }

  private renderList(): void {
    this.dirty = false;
    const { messages } = this;
    this.list.replaceChildren();
    if (!messages.length) {
      const empty = document.createElement('p');
      empty.className = 'message-history-empty';
      empty.textContent = 'No alerts yet. New alerts will appear here.';
      this.list.append(empty);
    }
    for (const message of [...messages].reverse()) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `message-history-item priority-${message.priority}${message.isRead ? ' read' : ''}`;
      const title = document.createElement('strong');
      title.textContent = message.title;
      const content = document.createElement('span');
      content.textContent = message.content;
      const time = document.createElement('time');
      time.dateTime = new Date(message.createdAt).toISOString();
      time.textContent = new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      row.append(title, content, time);
      row.addEventListener('click', () => {
        this.onRead(message);
        this.setOpen(false);
        this.toggle.focus();
      });
      this.list.append(row);
    }
  }
}
