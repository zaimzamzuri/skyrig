/**
 * The balancer: a small program at Cloudflare in front of both copies of the app.
 * It keeps nothing, so every place of Cloudflare notices by itself when a copy is down.
 */
export const BALANCER = String.raw`const REST_MS = 30000, PATIENCE_MS = 20000, SICK = new Set([502, 503, 504]);
const restsUntil = new Map();
const rests = (o) => (restsUntil.get(o) ?? 0) > Date.now();

async function ask(origin, request, seen, patience) {
  const target = new URL(seen.pathname + seen.search, origin);
  const headers = new Headers(request.headers);
  headers.set('x-forwarded-host', seen.host);
  headers.set('x-forwarded-proto', seen.protocol.slice(0, -1));
  const from = request.headers.get('cf-connecting-ip');
  if (from) headers.set('x-forwarded-for', from); else headers.delete('x-forwarded-for');
  const stop = new AbortController();
  const timer = patience ? setTimeout(() => stop.abort(), PATIENCE_MS) : undefined;
  try {
    return await fetch(target, { method: request.method, headers, body: request.body, redirect: 'manual', signal: stop.signal });
  } finally { clearTimeout(timer); }
}

export default {
  async fetch(request, env) {
    const origins = JSON.parse(env.ORIGINS);
    const seen = new URL(request.url);
    const awake = origins.filter((o) => !rests(o));
    const start = env.MODE === 'spread' && awake.length > 1 ? Math.floor(Math.random() * awake.length) : 0;
    const order = [...awake.slice(start), ...awake.slice(0, start), ...origins.filter((o) => !awake.includes(o))];
    // Only reading may be asked twice. An order that was sent once must never arrive twice.
    const tries = request.method === 'GET' || request.method === 'HEAD' ? order : order.slice(0, 1);
    let answer;
    for (const [i, origin] of tries.entries()) {
      const last = i === tries.length - 1;
      try {
        const r = await ask(origin, request, seen, !last);
        if (SICK.has(r.status)) restsUntil.set(origin, Date.now() + REST_MS); else restsUntil.delete(origin);
        if (!last && (SICK.has(r.status) || r.status === 429)) { await r.body?.cancel(); continue; }
        answer = r;
        // A redirect to the own address of a copy would lead visitors past the balancer.
        const to = r.headers.get('location');
        if (to && (to === origin || to.startsWith(origin + '/'))) {
          answer = new Response(r.body, r);
          answer.headers.set('location', seen.origin + to.slice(origin.length));
        }
        break;
      } catch { restsUntil.set(origin, Date.now() + REST_MS); }
    }
    return answer ?? new Response('The app does not answer right now. Please try again in a moment.\n', { status: 502, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '30' } });
  },
};
`;
