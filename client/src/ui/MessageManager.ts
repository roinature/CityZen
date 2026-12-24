import type { GameMessage, MessageState, MessagePriority } from '@cityzen/shared';
import { MessageHistory } from './MessageHistory.js';
import { MessageNotifications } from './MessageNotifications.js';

export interface MessageManagerCallbacks {
  onMessageRead?: (messageId: string) => void;
  onMessageClick?: (message: GameMessage) => void;
  onToggleToasts?: (enabled: boolean) => void;
}

export class MessageManager {
  private history: MessageHistory;
  private notifications: MessageNotifications;
  private state: MessageState;
  private callbacks: MessageManagerCallbacks;
  private toastsEnabled = true;

  constructor(parent: HTMLElement, callbacks: MessageManagerCallbacks = {}) {
    this.callbacks = callbacks;
    this.state = {
      messages: [],
      activeBanner: null,
      notifications: [],
      unreadCount: 0
    };

    // Create UI components
    this.notifications = new MessageNotifications(parent, (msg) => {
      this.markAsRead(msg.id);
      this.callbacks.onMessageClick?.(msg);
    });
    this.history = new MessageHistory(parent, (msg) => {
      this.markAsRead(msg.id);
      this.callbacks.onMessageClick?.(msg);
    }, () => {
      const unread = this.state.messages.filter(message => !message.isRead);
      unread.forEach(message => { message.isRead = true; });
      this.syncHistory();
      unread.forEach(message => this.callbacks.onMessageRead?.(message.id));
    }, (enabled) => {
      this.setToastsEnabled(enabled);
      this.callbacks.onToggleToasts?.(enabled);
    });
  }

  setToastsEnabled(enabled: boolean): void {
    this.toastsEnabled = enabled;
    this.history.setToastsEnabled(enabled);
    if (!enabled) this.notifications.clearAllNotifications();
  }

  isToastsEnabled(): boolean {
    return this.toastsEnabled;
  }

  // Add a new message to the system
  addMessage(message: GameMessage): void {
    if (this.state.messages.some(existing => existing.id === message.id)) return;
    this.state.messages.push(message);
    // Keep a bounded session history, including alerts whose toast has expired.
    this.state.messages = this.state.messages.slice(-100);
    this.syncHistory();
    this.showNotification(message);
  }

  private syncHistory(): void {
    this.state.unreadCount = this.state.messages.filter(message => !message.isRead).length;
    this.state.notifications = [...this.state.messages];
    this.history.update(this.state.messages);
  }

  // Add multiple messages at once
  addMessages(messages: GameMessage[]): void {
    // Sort by priority so most important messages are handled first
    const sortedMessages = [...messages].sort((a, b) => {
      const priorityOrder = { critical: 4, high: 3, medium: 2, low: 1 };
      return priorityOrder[b.priority] - priorityOrder[a.priority];
    });

    sortedMessages.forEach(message => this.addMessage(message));
  }

  private showNotification(message: GameMessage): void {
    if (!this.toastsEnabled) return;
    this.notifications.addNotification(message);
  }

  // Mark message as read
  markAsRead(messageId: string): void {
    const message = this.state.messages.find(m => m.id === messageId);
    if (message && !message.isRead) {
      message.isRead = true;
      this.syncHistory();
      this.callbacks.onMessageRead?.(messageId);
    }
  }

  // Get current state
  getState(): MessageState {
    return { ...this.state };
  }

  // Get unread message count
  getUnreadCount(): number {
    return this.state.unreadCount;
  }

  // Get messages by category
  getMessagesByCategory(category: string): GameMessage[] {
    return this.state.messages.filter(m => m.category === category);
  }

  // Get messages by priority
  getMessagesByPriority(priority: MessagePriority): GameMessage[] {
    return this.state.messages.filter(m => m.priority === priority);
  }

  // Clear all messages
  clearAllMessages(): void {
    this.state.messages = [];
    this.state.activeBanner = null;
    this.state.notifications = [];
    this.state.unreadCount = 0;
    
    this.notifications.clearAllNotifications();
    this.syncHistory();
  }

  // Clear messages by category
  clearMessagesByCategory(category: string): void {
    this.removeMessages(message => message.category === category);
  }

  // Expire old messages without leaving stale unread counts or toasts.
  expireOldMessages(): void {
    const now = Date.now();
    this.removeMessages(message => message.expiresAt !== undefined && message.expiresAt <= now);
  }

  private removeMessages(predicate: (message: GameMessage) => boolean): void {
    this.state.messages.filter(predicate).forEach(message => this.notifications.removeNotification(message.id));
    this.state.messages = this.state.messages.filter(message => !predicate(message));
    this.syncHistory();
  }

  // Configure notification settings
  setMaxNotifications(max: number): void {
    this.notifications.setMaxNotifications(max);
  }

  setNotificationLifetime(lifetime: number): void {
    this.notifications.setNotificationLifetime(lifetime);
  }

  // Alerts remain in the inbox; returning to the game does not replay old toasts.
  handleWindowFocus(): void {}
  handleWindowBlur(): void {}
}
