// Steers the engine inside the app through its own test interface, WebDriver BiDi.

import { patience } from './phone.ts';

interface Reply {
  type: 'success' | 'error' | 'event';
  id?: number;
  result?: unknown;
  error?: string;
  message?: string;
}

interface Waiting {
  done(result: unknown): void;
  failed(reason: Error): void;
}

export class Steering {
  readonly #socket: WebSocket;
  readonly #waiting = new Map<number, Waiting>();
  #last = 0;

  private constructor(socket: WebSocket) {
    this.#socket = socket;
    socket.onmessage = ({ data }) => {
      const reply = JSON.parse(String(data)) as Reply;
      const waiting = this.#waiting.get(reply.id ?? -1);
      if (!waiting) return;
      this.#waiting.delete(reply.id!);
      if (reply.type === 'error') waiting.failed(new Error(`${reply.error}: ${reply.message}`));
      else waiting.done(reply.result);
    };
    socket.onclose = () => {
      for (const { failed } of this.#waiting.values()) failed(new Error('The app went away'));
      this.#waiting.clear();
    };
  }

  /** Fails while the engine is not there yet. */
  static async connect(port: number): Promise<Steering> {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/session`);
    await new Promise((done, failed) => {
      socket.onopen = done;
      socket.onclose = socket.onerror = () => failed(new Error('The engine does not answer yet'));
    });
    const steering = new Steering(socket);
    await steering.ask('session.new', { capabilities: {} });
    return steering;
  }

  ask<Result = unknown>(method: string, params: object = {}): Promise<Result> {
    if (this.#socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error('The app went away'));
    const id = ++this.#last;
    this.#socket.send(JSON.stringify({ id, method, params }));
    return new Promise((done, failed) => {
      const clock = setTimeout(() => {
        this.#waiting.delete(id);
        failed(new Error(`The engine did not answer ${method}`));
      }, 20_000 * patience);
      const answered = <Value>(then: (value: Value) => void) => (value: Value) => {
        clearTimeout(clock);
        then(value);
      };
      this.#waiting.set(id, { done: answered((result: unknown) => done(result as Result)), failed: answered(failed) });
    });
  }

  /** The one page the app shows. */
  async page(): Promise<{ context: string; url: string }> {
    const { contexts } = await this.ask<{ contexts: { context: string; url: string }[] }>('browsingContext.getTree', { maxDepth: 0 });
    const [page] = contexts;
    if (!page || contexts.length > 1) throw new Error(`Expected one page, not ${contexts.length}`);
    return page;
  }

  /** The value of some code in the page, as far as it can be written as JSON. */
  async evaluate<Value>(code: string): Promise<Value> {
    const { context } = await this.page();
    const answer = await this.ask<{ type: string; result: { value: string }; exceptionDetails?: { text: string } }>('script.evaluate', {
      expression: `(async () => JSON.stringify(await (${code})) ?? 'null')()`,
      target: { context },
      awaitPromise: true,
    });
    if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.text);
    return JSON.parse(answer.result.value) as Value;
  }

  /** A finger on the middle of something in the page. */
  async tap(selector: string): Promise<void> {
    const [x, y] = await this.evaluate<[number, number]>(
      `(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2].map(Math.round); })()`,
    );
    const { context } = await this.page();
    await this.ask('input.performActions', {
      context,
      actions: [
        {
          type: 'pointer',
          id: 'finger',
          parameters: { pointerType: 'touch' },
          actions: [{ type: 'pointerMove', x, y }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }],
        },
      ],
    });
  }

  /** What was copied goes into the field with the cursor. */
  async paste(): Promise<void> {
    const { context } = await this.page();
    const control = '\uE009';
    await this.ask('input.performActions', {
      context,
      actions: [
        {
          type: 'key',
          id: 'keyboard',
          actions: [{ type: 'keyDown', value: control }, { type: 'keyDown', value: 'v' }, { type: 'keyUp', value: 'v' }, { type: 'keyUp', value: control }],
        },
      ],
    });
  }

  close(): void {
    this.#socket.onclose = null;
    this.#socket.close();
  }
}
