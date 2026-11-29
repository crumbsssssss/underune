/**
 * Typed client for the main process. Every call returns the real value or
 * throws an UnderuneError carrying the main process's error code and hint.
 *
 *   const games = await api('games.list');
 */
import { UnderuneError } from '@shared/errors';
import type { ApiArgs, ApiMethod, ApiResult, EventName, UnderuneBridge, UnderuneEvents } from '@shared/ipc';

declare global {
  interface Window {
    underune: UnderuneBridge;
  }
}

export async function api<M extends ApiMethod>(method: M, ...args: ApiArgs<M>): Promise<Awaited<ApiResult<M>>> {
  const envelope = await window.underune.invoke(method, ...args);
  if (envelope.ok) return envelope.value as Awaited<ApiResult<M>>;
  throw new UnderuneError(envelope.error.code, envelope.error.message, { hint: envelope.error.hint, details: envelope.error.details });
}

export function onEvent<E extends EventName>(event: E, listener: (payload: UnderuneEvents[E]) => void): () => void {
  return window.underune.on(event, listener);
}

export const errorText = (err: unknown): { title: string; hint?: string } =>
  err instanceof UnderuneError ? { title: err.message, hint: err.hint } : { title: err instanceof Error ? err.message : String(err) };
/* Made by Crumbs + 21kid */
