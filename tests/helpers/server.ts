/**
 * A tiny local HTTP file server for download tests. It can serve files with
 * or without HTTP Range support, throttle responses (so tests can pause a
 * download mid-way) and fail on purpose.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface ServedFile {
  data: Buffer;
  ranges?: boolean;
  /** Bytes per tick (with 15 ms between ticks). 0 = send at once. */
  throttle?: number;
  failTimes?: number;
  status?: number;
}

export interface TestServer {
  url: string;
  files: Map<string, ServedFile>;
  hits: { path: string; range: string | undefined }[];
  close: () => Promise<void>;
}

export async function startServer(): Promise<TestServer> {
  const files = new Map<string, ServedFile>();
  const hits: TestServer['hits'] = [];
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const path = (req.url ?? '/').split('?')[0];
    hits.push({ path, range: req.headers.range });
    const f = files.get(path);
    if (!f) {
      res.writeHead(404).end('not found');
      return;
    }
    if (f.failTimes && f.failTimes > 0) {
      f.failTimes--;
      res.writeHead(f.status ?? 500).end('server error');
      return;
    }
    let start = 0;
    const range = req.headers.range?.match(/bytes=(\d+)-/);
    if (f.ranges && range) {
      start = Number(range[1]);
      if (start >= f.data.length) {
        res.writeHead(416).end();
        return;
      }
      res.writeHead(206, { 'Content-Length': f.data.length - start, 'Content-Range': `bytes ${start}-${f.data.length - 1}/${f.data.length}` });
    } else {
      res.writeHead(200, { 'Content-Length': f.data.length });
    }
    const body = f.data.subarray(start);
    if (!f.throttle) {
      res.end(body);
      return;
    }
    let pos = 0;
    const tick = () => {
      if (res.destroyed) return;
      if (pos >= body.length) return void res.end();
      const chunk = body.subarray(pos, pos + f.throttle!);
      pos += chunk.length;
      res.write(chunk);
      setTimeout(tick, 15);
    };
    tick();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    files,
    hits,
    close: () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(() => r());
      })
  };
}
/* Made by Crumbs + 21kid */
