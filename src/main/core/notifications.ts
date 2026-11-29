/**
 * In-app notifications (the bell in the header). Stored in SQLite so they
 * survive restarts; only the newest 200 are kept.
 */
import type { AppNotification } from '@shared/types';
import type { Database } from '../db/database';
import type { EventBus } from './events';
import { newId, nowIso } from './fsx';

interface Row {
  id: string;
  level: AppNotification['level'];
  title: string;
  message: string;
  created_at: string;
  read: number;
}

const toNotification = (r: Row): AppNotification => ({
  id: r.id,
  level: r.level,
  title: r.title,
  message: r.message,
  createdAt: r.created_at,
  read: r.read === 1
});

export class NotificationService {
  /** Called for every new notification (e.g. to show an OS toast). */
  onAdded: ((n: AppNotification) => void) | null = null;

  constructor(private readonly db: Database, private readonly events: EventBus) {}

  add(level: AppNotification['level'], title: string, message: string): AppNotification {
    const n: AppNotification = { id: newId(), level, title, message, createdAt: nowIso(), read: false };
    this.db.run(
      'INSERT INTO notifications (id, level, title, message, created_at, read) VALUES (?, ?, ?, ?, ?, 0)',
      n.id, n.level, n.title, n.message, n.createdAt
    );
    this.db.run('DELETE FROM notifications WHERE id NOT IN (SELECT id FROM notifications ORDER BY created_at DESC LIMIT 200)');
    this.events.emit('notifications.added', n);
    this.onAdded?.(n);
    return n;
  }

  list(): AppNotification[] {
    return this.db.all<Row>('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 200').map(toNotification);
  }

  markRead(ids: string[] | 'all'): void {
    if (ids === 'all') this.db.run('UPDATE notifications SET read = 1');
    else for (const id of ids) this.db.run('UPDATE notifications SET read = 1 WHERE id = ?', id);
  }

  clear(): void {
    this.db.run('DELETE FROM notifications');
  }
}
/* Made by Crumbs + 21kid */
