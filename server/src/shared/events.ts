/**
 * In-process event bus. Modules publish facts (e.g. `entry.created`) and other modules
 * subscribe, so new features can react without editing the publisher.
 */
export interface EventMap {
  'user.registered': { userId: string };
  'user.passwordChanged': { userId: string };
  'entry.created': { userId: string; entryId: string; type: string; amount: number; occurredOn: string };
  'entry.updated': { userId: string; entryId: string };
  'entry.deleted': { userId: string; entryId: string };
  'savings.deposited': { userId: string; goalId: string; depositId: string; amount: number };
}

type Handler<K extends keyof EventMap> = (payload: EventMap[K]) => void | Promise<void>;

export class EventBus {
  private handlers = new Map<keyof EventMap, Handler<never>[]>();
  constructor(private onError: (err: unknown, event: string) => void = () => {}) {}

  on<K extends keyof EventMap>(event: K, handler: Handler<K>): () => void {
    const list = this.handlers.get(event) ?? [];
    list.push(handler as Handler<never>);
    this.handlers.set(event, list);
    return () => {
      const i = list.indexOf(handler as Handler<never>);
      if (i >= 0) list.splice(i, 1);
    };
  }

  /** Handlers run after the caller's work; a failing subscriber never breaks the publisher. */
  async emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): Promise<void> {
    for (const handler of this.handlers.get(event) ?? []) {
      try {
        await (handler as Handler<K>)(payload);
      } catch (err) {
        this.onError(err, event);
      }
    }
  }
}
