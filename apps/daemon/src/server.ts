import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { z } from 'zod';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { SkyrigClient } from '@skyrig/client';
import { SkyrigError } from '@skyrig/contracts';
import type { Logger } from '@skyrig/logging';
import { createMcp } from '@skyrig/mcp';
import type { Who } from './auth.ts';
import { routes, type Call, type Route, type Services } from './routes.ts';

const RANK = { anyone: 0, reader: 1, agent: 2, owner: 3 } as const;
const STATUS: Partial<Record<string, number>> = {
  AUTH_REQUIRED: 401, PERMISSION_DENIED: 403, APPROVAL_REQUIRED: 403, RESOURCE_NOT_FOUND: 404, RESOURCE_CONFLICT: 409, OPERATION_IN_PROGRESS: 409,
  VALIDATION_FAILED: 400, INVALID_CONFIGURATION: 400, RATE_LIMITED: 429, INTERNAL_ERROR: 500, PROVIDER_UNAVAILABLE: 502, CAPABILITY_UNSUPPORTED: 501,
};
const COOKIE = 'skyrig_session';
const cookieOf = (q: FastifyRequest) => (q.headers.cookie ?? '').split(';').map((c) => c.trim().split('=')).find(([n]) => n === COOKIE)?.[1];

const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', woff2: 'font/woff2' };
function webFiles(dir: string): Map<string, { type: string; data: Buffer }> {
  return new Map((readdirSync(dir, { recursive: true, withFileTypes: true })).filter((d) => d.isFile()).flatMap((d) => {
    const full = join(d.parentPath, d.name);
    const type = TYPES[d.name.split('.').pop() ?? ''];
    return type ? [[`/${relative(dir, full).replaceAll('\\', '/')}`, { type, data: readFileSync(full) }] as const] : [];
  }));
}

export function openApi(list: readonly Route[], version: string): unknown {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of list) {
    const names = [...r.path.matchAll(/:(\w+)/g)].map((m) => m[1]!);
    (paths[r.path.replace(/:(\w+)/g, '{$1}')] ??= {})[r.method.toLowerCase()] = {
      summary: r.summary, ...(r.role === 'anyone' ? { security: [] } : { description: `Needs the role: ${r.role}.` }),
      parameters: names.map((name) => ({ name, in: 'path', required: true, schema: { type: 'string' } })),
      ...(r.body ? { requestBody: { required: true, content: { 'application/json': { schema: z.toJSONSchema(r.body, { io: 'input' }) } } } } : {}),
      responses: { 200: { description: 'success: true, with the result in data' }, default: { description: 'success: false, with the reason in error' } },
    };
  }
  return { openapi: '3.1.0', info: { title: 'Skyrig', version }, servers: [{ url: '/api/v1' }], security: [{ key: [] }], components: { securitySchemes: { key: { type: 'http', scheme: 'bearer' } } }, paths };
}

export function createServer(s: Services & { logger: Logger; webDir?: string }): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: 1024 * 1024, genReqId: () => `req_${randomUUID()}`, requestTimeout: 60_000 });
  const list = routes(s);

  /** A web page somewhere else can reach this computer too, so a local address alone proves nothing. */
  app.addHook('onRequest', async (q, a) => {
    a.headers({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });
    const port = q.socket.localPort;
    const host = q.headers.host ?? '';
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) throw new SkyrigError('PERMISSION_DENIED', 'Skyrig only answers on this computer.');
    const origin = q.headers.origin;
    if (origin !== undefined && origin !== `http://${host}`) throw new SkyrigError('PERMISSION_DENIED', 'Another website may not use Skyrig.');
    if (q.headers['sec-fetch-site'] === 'cross-site') throw new SkyrigError('PERMISSION_DENIED', 'Another website may not use Skyrig.');
  });
  app.setErrorHandler((e: Error & { statusCode?: number }, q, a) => {
    const known = e instanceof SkyrigError ? e
      : (e.statusCode ?? 500) < 500 ? new SkyrigError('VALIDATION_FAILED', 'This request cannot be read.') : new SkyrigError('INTERNAL_ERROR', 'Something went wrong inside Skyrig.');
    if (known.code === 'INTERNAL_ERROR') s.logger.log('error', 'request failed', { requestId: q.id, error: e });
    return a.code(STATUS[known.code] ?? 422).send({ success: false, error: known.toBody(), meta: { requestId: q.id } });
  });
  app.setNotFoundHandler(() => { throw new SkyrigError('RESOURCE_NOT_FOUND', 'There is nothing at this address.'); });

  const who = (q: FastifyRequest): Who | null => {
    const bearer = /^Bearer (sky_[\w-]{43})$/.exec(q.headers.authorization ?? '')?.[1];
    if (bearer) return s.auth.keyHolder(bearer);
    const c = cookieOf(q);
    if (!c) return null;
    if (q.method !== 'GET' && q.headers['x-skyrig'] !== '1') throw new SkyrigError('PERMISSION_DENIED', 'The x-skyrig header is missing.');
    return s.auth.session(c);
  };
  const ok = (q: FastifyRequest, data: unknown) => ({ success: true, data: data === undefined ? {} : data, meta: { requestId: q.id } });
  const read = <T>(schema: z.ZodType<T>, body: unknown): T => {
    const p = schema.safeParse(body);
    if (!p.success) throw new SkyrigError('VALIDATION_FAILED', 'Something in this request is not right.', { details: { issues: p.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) } });
    return p.data;
  };

  /** For coding agents that connect to an address instead of starting a program. It takes a key, never the session of a browser, and does what that key may do. */
  app.post('/mcp', async (q, a) => {
    const key = /^Bearer (sky_[\w-]{43})$/.exec(q.headers.authorization ?? '')?.[1];
    if (!key || !s.auth.keyHolder(key)) throw new SkyrigError('AUTH_REQUIRED', 'Send a key of Skyrig as: Authorization: Bearer sky_...');
    const server = createMcp(new SkyrigClient(`http://127.0.0.1:${q.socket.localPort}`, key), s.version);
    const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
    a.hijack();
    a.raw.on('close', () => { void server.close(); });
    await server.connect(transport as never);
    await transport.handleRequest(q.raw, a.raw, q.body);
  });
  app.route({ method: ['GET', 'DELETE'], url: '/mcp', handler: async (_q, a) => a.code(405).header('allow', 'POST').send() });

  if (s.webDir) {
    // The list of files is read once, so an address can only ever name a file that is on it.
    const files = webFiles(s.webDir);
    app.get('/*', async (q, a) => {
      const f = files.get(new URL(q.url, 'http://x').pathname.replace(/^\/$/, '/index.html'));
      if (!f) throw new SkyrigError('RESOURCE_NOT_FOUND', 'There is nothing at this address.');
      return a.header('content-type', f.type).send(f.data);
    });
  }

  void app.register(async (api) => {
    const Pass = z.strictObject({ passphrase: z.string().min(1).max(500) });
    const cookie = (a: FastifyReply, t: string, age: number) => a.header('set-cookie', `${COOKIE}=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}`);
    api.post('/setup', async (q, a) => { cookie(a, await s.auth.setUp(read(Pass, q.body).passphrase), 12 * 3600); return ok(q, {}); });
    api.post('/session', async (q, a) => { cookie(a, await s.auth.signIn(read(Pass, q.body).passphrase), 12 * 3600); return ok(q, {}); });
    api.post('/session/end', async (q, a) => { const c = cookieOf(q); if (c && who(q)) s.auth.signOut(c); cookie(a, '', 0); return ok(q, {}); });
    api.get('/openapi.json', async () => openApi(list, s.version));
    for (const r of list) {
      api.route({
        method: r.method, url: r.path,
        handler: async (q) => {
          const w = r.role === 'anyone' ? { id: 'anyone', role: 'reader' as const, projectId: null } : who(q);
          if (!w) throw new SkyrigError('AUTH_REQUIRED', 'Please sign in or send a key.');
          if (RANK[w.role] < RANK[r.role]) throw new SkyrigError('PERMISSION_DENIED', r.role === 'owner' ? 'Only the owner may do this, in the Skyrig window.' : 'This key may only read.');
          const key = q.headers['idempotency-key'];
          const call: Call = { who: w, params: q.params as Record<string, string>, query: q.query as Record<string, string>, body: r.body ? read(r.body, q.body) : undefined, key: typeof key === 'string' ? key : undefined, requestId: q.id };
          return ok(q, await r.run(call as Call<never>));
        },
      });
    }
  }, { prefix: '/api/v1' });
  return app;
}
