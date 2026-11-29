/**
 * A tiny typed event bus. Services emit events here; the main entry point
 * forwards every event to the UI windows over IPC (see main/index.ts).
 * Unit tests can subscribe directly to observe what a service announced.
 */
import type { EventName, UnderuneEvents } from '@shared/ipc';

type Listener = <E extends EventName>(event: E, payload: UnderuneEvents[E]) => void;

export class EventBus {
  private listeners = new Set<Listener>();

  emit<E extends EventName>(event: E, payload: UnderuneEvents[E]): void {
    for (const l of this.listeners) {
      try {
        l(event, payload);
      } catch {
        /* a broken listener must not break the emitter */
      }
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
/* Made by Crumbs + 21kid */
