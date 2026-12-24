import type { GameMessage } from '@cityzen/shared';

export class MessageNotifications {
  private container: HTMLDivElement;
  private notifications: Map<string, HTMLDivElement> = new Map();
  private maxNotifications: number = 3;
  private notificationLifetime: number = 4000;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private onClick?: (message: GameMessage) => void;

  constructor(parent: HTMLElement, onClick?: (message: GameMessage) => void) {
    this.onClick = onClick;
    this.container = document.createElement('div');
    this.container.className = 'message-notifications';
    this.container.setAttribute('role', 'status');
    this.container.setAttribute('aria-live', 'polite');
    parent.appendChild(this.container);
  }

  addNotification(message: GameMessage): void {
    // Check if this message already exists (avoid duplicates)
    if (this.notifications.has(message.id)) {
      return;
    }

    const notification = this.createNotificationElement(message);
    this.notifications.set(message.id, notification);

    // Add to container (pure compositor fade, no forced rAF reflow)
    this.container.prepend(notification);

    // Auto-remove after lifetime
    this.scheduleRemoval(message.id, this.notificationLifetime);

    // Limit number of notifications
    this.enforceNotificationLimit();
  }

  private createNotificationElement(message: GameMessage): HTMLDivElement {
    const notification = document.createElement('div');
    notification.className = `message-notification enter ${message.category} priority-${message.priority}`;

    const icon = document.createElement('div');
    icon.className = 'notification-icon';
    icon.textContent = this.getIconForCategory(message.category);

    const content = document.createElement('div');
    content.className = 'notification-content';
    const title = document.createElement('div');
    title.className = 'notification-title';
    title.textContent = message.title;
    const body = document.createElement('div');
    body.className = 'notification-message';
    body.textContent = message.content;
    content.append(title, body);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'notification-close';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.textContent = '×';

    notification.append(icon, content, closeBtn);
    notification.tabIndex = 0;
    notification.setAttribute('role', 'group');
    notification.setAttribute('aria-label', message.title);
    notification.addEventListener('keydown', (event) => {
      if (event.target === notification && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        notification.click();
      }
    });

    // Add event listeners
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.removeNotification(message.id);
    });

    // Click to focus/handle and remove
    notification.addEventListener('click', () => {
      this.onClick?.(message);
      this.removeNotification(message.id);
    });

    // Hover to pause auto-removal
    const pauseAutoRemoval = () => {
      clearTimeout(this.timers.get(message.id));
      this.timers.delete(message.id);
    };
    const resumeAutoRemoval = () => {
      if (!notification.matches(':hover') && !notification.contains(document.activeElement)) {
        this.scheduleRemoval(message.id, 2000);
      }
    };
    notification.addEventListener('mouseenter', pauseAutoRemoval);
    notification.addEventListener('mouseleave', resumeAutoRemoval);
    notification.addEventListener('focusin', pauseAutoRemoval);
    notification.addEventListener('focusout', resumeAutoRemoval);

    return notification;
  }

  private getIconForCategory(category: string): string {
    const icons = {
      economy: '💰',
      population: '👥',
      happiness: '😊',
      development: '🏗️',
      achievement: '🏆',
      system: '⚙️'
    };
    return icons[category as keyof typeof icons] || '📢';
  }

  private scheduleRemoval(messageId: string, delay: number): void {
    clearTimeout(this.timers.get(messageId));
    this.timers.set(messageId, setTimeout(() => {
      this.removeNotification(messageId);
    }, delay));
  }

  removeNotification(messageId: string): void {
    const notification = this.notifications.get(messageId);
    if (!notification) return;

    clearTimeout(this.timers.get(messageId));
    this.timers.delete(messageId);
    this.notifications.delete(messageId);

    // Add exit animation
    notification.classList.add('exit');
    
    // Remove after animation
    setTimeout(() => {
      if (notification.parentNode) {
        notification.parentNode.removeChild(notification);
      }
    }, 160);
  }

  private enforceNotificationLimit(): void {
    const notificationArray = Array.from(this.notifications.entries());
    
    if (notificationArray.length > this.maxNotifications) {
      // Remove oldest notifications
      const toRemove = notificationArray.slice(0, notificationArray.length - this.maxNotifications);
      toRemove.forEach(([id]) => {
        this.removeNotification(id);
      });
    }
  }

  clearAllNotifications(): void {
    Array.from(this.notifications.keys()).forEach(id => {
      this.removeNotification(id);
    });
  }

  getNotificationCount(): number {
    return this.notifications.size;
  }

  setMaxNotifications(max: number): void {
    this.maxNotifications = Math.max(1, max);
    this.enforceNotificationLimit();
  }

  setNotificationLifetime(lifetime: number): void {
    this.notificationLifetime = lifetime;
  }
}