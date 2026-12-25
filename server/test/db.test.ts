import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPgDb } from '../src/shared/db.js';

const msg = (type: string, body: Buffer) => {
  const head = Buffer.alloc(5);
  head.write(type);
  head.writeInt32BE(body.length + 4, 1);
  return Buffer.concat([head, body]);
};
const READY = msg('Z', Buffer.from('I'));

/** Just enough of the PostgreSQL protocol to connect and answer simple queries. */
async function fakePostgres() {
  const sockets: net.Socket[] = [];
  const server = net.createServer((s) => {
    sockets.push(s);
    s.on('error', () => {});
    s.once('data', () => {
      s.write(Buffer.concat([msg('R', Buffer.alloc(4)), READY]));
      s.on('data', (d) => {
        if (d.toString('latin1', 0, 1) === 'Q') s.write(Buffer.concat([msg('C', Buffer.from('SELECT 0\0')), READY]));
      });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { server, sockets, url: `postgres://u:p@127.0.0.1:${(server.address() as AddressInfo).port}/x` };
}

afterEach(() => vi.restoreAllMocks());

describe('lost PostgreSQL connections (a hosted database going to sleep)', () => {
  it('survives losing an idle connection and reconnects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const pgServer = await fakePostgres();
    const db = createPgDb(pgServer.url);
    await db.exec('SELECT 1');
    pgServer.sockets[0].destroy();
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    await db.exec('SELECT 1');
    expect(pgServer.sockets).toHaveLength(2);
    await db.close();
    pgServer.server.close();
  });

  it('survives losing the connection in the middle of a transaction', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const pgServer = await fakePostgres();
    const db = createPgDb(pgServer.url);
    await expect(
      db.transaction(async () => {
        pgServer.sockets[0].destroy();
        await new Promise((r) => setTimeout(r, 50));
        throw new Error('original');
      }),
    ).rejects.toThrow('original');
    await db.exec('SELECT 1');
    await db.close();
    pgServer.server.close();
  });
});
