import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { OsVault, memoryEntries, newRef } from '@skyrig/credential-vault';
import { Redactor } from '@skyrig/logging';
import type { SkyrigError } from '@skyrig/contracts';
import { HttpClient, type HttpOptions } from '@skyrig/provider-sdk';

let server: Server | undefined;
afterEach(() => { server?.closeAllConnections(); server?.close(); server = undefined; });
async function client(handler: RequestListener, o: Partial<HttpOptions> = {}) {
  server = createServer(handler);
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  const waits: number[] = [];
  const c = new HttpClient({
    provider: 'testcloud', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`,
    authorize: async () => ({ authorization: 'Bearer key' }), sleep: async (ms) => { waits.push(ms); }, ...o,
  });
  return { c, waits };
}

describe('web client', () => {
  it('repeats a read, and waits as long as it is told', async () => {
    let n = 0;
    const { c, waits } = await client((_q, s) => { n++; if (n === 1) s.writeHead(429, { 'retry-after': '3' }).end(); else if (n === 2) s.writeHead(503).end(); else s.end('{"ok":1}'); });
    expect(await c.json({ path: '/things' })).toEqual({ ok: 1 });
    expect(n).toBe(3);
    expect(waits[0]).toBe(3000);
  });
  it('never repeats a create that may have worked', async () => {
    let n = 0;
    const { c } = await client((_q, s) => { n++; s.destroy(); });
    await expect(c.json({ method: 'POST', path: 'things', json: {} })).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE', details: { outcome: 'unknown' } });
    expect(n).toBe(1);
  });
  it('does not try again when the key is wrong', async () => {
    let n = 0;
    const { c } = await client((_q, s) => { n++; s.writeHead(401).end(); });
    await expect(c.json({ path: 'x' })).rejects.toMatchObject({ code: 'CREDENTIAL_EXPIRED', retryable: false });
    expect(n).toBe(1);
  });
  it('passes on the code of an error, never its text', async () => {
    const { c } = await client((_q, s) => s.writeHead(400).end('{"code":"BAD_NAME","message":"token abc and <b>more</b>"}'), { errorCode: (b) => (b as { code: unknown }).code });
    const e = (await c.json({ path: 'x' }).catch((x: unknown) => x)) as SkyrigError;
    expect(e.details).toEqual({ status: 400, upstreamCode: 'BAD_NAME' });
    expect(JSON.stringify(e.toBody())).not.toMatch(/token abc|<b>/);
  });
  it('does not follow a redirect with the key in its hand', async () => {
    let n = 0;
    const { c } = await client((_q, s) => { n++; s.writeHead(302, { location: '/api/v1/other' }).end(); });
    await expect(c.json({ path: 'x' })).rejects.toMatchObject({ details: { status: 302 } });
    expect(n).toBe(1);
  });
  it('takes a foreign address for a name inside the provider, so the key never goes there', async () => {
    let asked = '';
    const { c } = await client((q, s) => { asked = q.url ?? ''; s.end('{}'); });
    await c.json({ path: 'https://evil.example/x' });
    await c.json({ path: '//evil.example/x' });
    expect(asked).toMatch(/^\/api\/v1\//);
  });
  it('gives up in time and stays inside the provider', async () => {
    const { c } = await client(() => undefined, { timeoutMs: 80, attempts: 1 });
    await expect(c.json({ path: 'x' })).rejects.toThrow(/in time/);
    await expect(c.json({ path: '../../admin' })).rejects.toThrow(/leaves the provider/);
    expect(() => new HttpClient({ provider: 'p', baseUrl: 'http://example.com', authorize: async () => ({}) })).toThrow(/HTTPS/);
  });
});

describe('vault', () => {
  it('keeps long secrets, replaces them and leaves nothing behind', async () => {
    const m = new Map<string, Uint8Array>();
    const red = new Redactor();
    const v = new OsVault(memoryEntries(m), red);
    const ref = newRef('google');
    const long = 'kü'.repeat(2500);
    await v.put(ref, long);
    expect(await v.get(ref)).toBe(long);
    expect(Math.max(...[...m.values()].map((x) => x.length))).toBeLessThanOrEqual(2560);
    await v.put(ref, 'short-secret');
    expect(m.size).toBe(2);
    expect(red.text('x short-secret')).toBe('x [hidden]');
    await v.delete(ref);
    expect(m.size).toBe(0);
    await expect(v.get(ref)).rejects.toMatchObject({ code: 'USER_ACTION_REQUIRED' });
  });
  it('keeps the old secret when a write is cut short', async () => {
    const m = new Map<string, Uint8Array>();
    const good = memoryEntries(m);
    const ref = newRef('neon');
    await new OsVault(good, new Redactor()).put(ref, 'old-secret');
    let writes = 0;
    const bad = new OsVault((a) => ({ ...good(a), write: async (x) => { if (++writes === 2) throw new Error('full'); await good(a).write(x); } }), new Redactor());
    await expect(bad.put(ref, 'n'.repeat(5000))).rejects.toThrow(/did not accept/);
    expect(await new OsVault(good, new Redactor()).get(ref)).toBe('old-secret');
    expect(m.size).toBe(2);
  });
});
