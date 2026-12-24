// Stands in for the whole internet, for the tests of the desktop app and of the phone app.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { IncomingHttpHeaders } from 'node:http';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';

export interface Request {
  url: URL;
  method: string;
  headers: IncomingHttpHeaders;
  /** What was sent along. */
  body: Buffer;
}

export interface Answer {
  status?: number;
  headers?: Record<string, string>;
  body?: string | Buffer;
  /** Milliseconds to wait before answering. */
  after?: number;
}

/** Answers one request, or returns nothing for an empty page. */
export type Site = (request: Request) => Answer | string | void | Promise<Answer | string | void>;

/** What a server proves with that it is who it says. */
export interface Proof {
  key: Buffer;
  cert: Buffer;
}

export function html(body: string, head = ''): Answer {
  return {
    headers: { 'content-type': 'text/html; charset=utf-8' },
    body: `<!doctype html><html><head><title>Stand-in</title>${head}</head><body>${body}</body></html>`,
  };
}

/** Every address on the internet, answered by the test. Notes down what was asked for. */
export async function startInternet(site: Site, requests: Request[], proof: Proof, port = 0): Promise<{ port: number; stop(): void }> {
  const sockets = new Set<Duplex>();
  const server: Server = createServer(proof, async (incoming, outgoing) => {
    const url = new URL(incoming.url ?? '/', `https://${incoming.headers.host ?? 'unknown'}`);
    const request: Request = { url, method: incoming.method ?? 'GET', headers: incoming.headers, body: Buffer.alloc(0) };
    requests.push(request);
    try {
      request.body = Buffer.concat(await incoming.toArray());
    } catch {
      // Gone before it had said everything.
      return;
    }
    const reply = (await site(request)) ?? { status: 204 };
    const answer = typeof reply === 'string' ? html(reply) : reply;
    const send = () => {
      outgoing.writeHead(answer.status ?? 200, { 'cache-control': 'no-store', ...answer.headers });
      outgoing.end(answer.body);
    };
    if (answer.after) setTimeout(send, answer.after);
    else send();
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done));
  return {
    port: (server.address() as AddressInfo).port,
    stop() {
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  };
}

let made: Proof | undefined;

/** A certificate for this run only, for an engine that is told not to check it. */
export function throwaway(): Proof {
  if (made) return made;
  const folder = mkdtempSync(join(tmpdir(), 'sway-certificate-'));
  const key = join(folder, 'key.pem');
  const cert = join(folder, 'cert.pem');
  execFileSync(
    'openssl',
    ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', '/CN=stand-in', '-keyout', key, '-out', cert],
    { stdio: 'ignore' },
  );
  made = { key: readFileSync(key), cert: readFileSync(cert) };
  rmSync(folder, { recursive: true, force: true });
  return made;
}
