import type { AppEvent, AppEventType } from '../shared/types.ts';

export type EventListener = (event: AppEvent) => void;

export class EventBus {
  private listeners: Set<EventListener> = new Set();

  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(
    event: Omit<AppEvent, 'timestamp'> & { timestamp?: string },
  ): AppEvent {
    const fullEvent: AppEvent = {
      ...event,
      timestamp: event.timestamp ?? new Date().toISOString(),
    };
    for (const listener of this.listeners) {
      try {
        listener(fullEvent);
      } catch {
        // Ignore individual subscriber delivery errors so other listeners continue receiving events.
      }
    }
    return fullEvent;
  }

  emitType(
    type: AppEventType,
    fields: Omit<AppEvent, 'type' | 'timestamp'> = {},
  ): AppEvent {
    return this.emit({ type, ...fields });
  }

  get subscriberCount(): number {
    return this.listeners.size;
  }
}

export const eventBus = new EventBus();

export function emitEvent(
  event: Omit<AppEvent, 'timestamp'> & { timestamp?: string },
): AppEvent {
  return eventBus.emit(event);
}

// A request can be cancelled while the route is still loading its initial
// snapshot. Abort listeners do not fire retroactively in that case.
export function closeEventStreamOnAbort(
  client: AbortSignal,
  shutdown: AbortSignal | undefined,
  controller: ReadableStreamDefaultController<Uint8Array>,
  cleanup: () => void,
) {
  const combined = shutdown ? AbortSignal.any([client, shutdown]) : client;
  const close = () => {
    cleanup();
    try {
      controller.close();
    } catch {
      // The HTTP client may have already cancelled the stream.
    }
  };
  if (combined.aborted) return close();
  combined.addEventListener('abort', close, { once: true });
}
