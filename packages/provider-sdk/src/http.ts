import { SkyrigError, type ErrorCode } from '@skyrig/contracts';

export interface HttpOptions {
  provider: string;
  baseUrl: string;
  /** Adds the credentials. Called for every attempt, so short-lived tokens can be renewed. */
  authorize: (request: { method: string; url: URL }) => Promise<Record<string, string>>;
  /** For sign-ins that answer a question of the server first (HTTP Digest). true: ask again with the answer. */
  challenge?: (header: string) => boolean;
  /** Picks the short machine-readable code out of an error answer. The text itself is never passed on. */
  errorCode?: (body: unknown) => unknown;
  fetch?: typeof fetch;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  timeoutMs?: number;
  attempts?: number;
}
export interface HttpRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  query?: Record<string, string | number | boolean | undefined>;
  json?: unknown;
  body?: string | Uint8Array | FormData;
  headers?: Record<string, string>;
  /** Only GET is repeated by default: a repeated POST could create a thing twice. */
  repeatable?: boolean;
  signal?: AbortSignal;
}

const MAX_BODY = 8 * 1024 * 1024;
const byStatus = (s: number): [ErrorCode, string, boolean] =>
  s === 401 ? ['CREDENTIAL_EXPIRED', 'did not accept the key', false]
  : s === 402 ? ['QUOTA_EXCEEDED', 'has no free capacity left for this account', false]
  : s === 403 ? ['PERMISSION_DENIED', 'says the key may not do this', false]
  : s === 404 ? ['RESOURCE_NOT_FOUND', 'does not know this resource', false]
  : s === 409 ? ['RESOURCE_CONFLICT', 'reports a conflict with something that exists', false]
  : s === 423 ? ['RESOURCE_CONFLICT', 'is still busy with this resource', true]
  : s === 429 ? ['RATE_LIMITED', 'asks to slow down', true]
  : s >= 500 ? ['PROVIDER_UNAVAILABLE', 'has a problem right now', true]
  : ['VALIDATION_FAILED', 'did not accept the request', false];

export class HttpClient {
  readonly #o: Required<Pick<HttpOptions, 'fetch' | 'sleep' | 'timeoutMs' | 'attempts'>> & HttpOptions;
  readonly #base: URL;
  #failures = 0;
  #openUntil = 0;

  constructor(o: HttpOptions) {
    this.#base = new URL(o.baseUrl.endsWith('/') ? o.baseUrl : `${o.baseUrl}/`);
    const local = ['127.0.0.1', '[::1]', 'localhost'].includes(this.#base.hostname);
    if (this.#base.protocol !== 'https:' && !local) throw new SkyrigError('INVALID_CONFIGURATION', 'Providers are only called over HTTPS.');
    this.#o = { fetch, sleep, timeoutMs: 30_000, attempts: 4, ...o };
  }

  async json<T = unknown>(r: HttpRequest): Promise<T> {
    const { text } = await this.send(r);
    if (text === '') return undefined as T;
    try { return JSON.parse(text) as T; } catch { throw this.#error('PROVIDER_UNAVAILABLE', 'sent an answer that is not JSON', false, {}); }
  }

  async send(r: HttpRequest): Promise<{ status: number; headers: Headers; text: string }> {
    const method = r.method ?? 'GET';
    const url = new URL(`./${r.path.replace(/^\/+/, '')}`, this.#base);
    if (url.origin !== this.#base.origin || !url.pathname.startsWith(this.#base.pathname)) throw new SkyrigError('VALIDATION_FAILED', 'The address leaves the provider.');
    for (const [k, v] of Object.entries(r.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
    if (Date.now() < this.#openUntil) throw this.#error('PROVIDER_UNAVAILABLE', 'failed several times in a row, so Skyrig waits a moment', true, {});
    const repeatable = r.repeatable ?? method === 'GET';
    for (let attempt = 1; ; attempt++) {
      const { error, waitMs, answer } = await this.#once(method, url, r, repeatable);
      if (answer) { this.#failures = 0; return answer; }
      const down = error.code === 'PROVIDER_UNAVAILABLE';
      this.#failures = down ? this.#failures + 1 : 0;
      if (this.#failures >= 8) { this.#openUntil = Date.now() + 30_000; this.#failures = 0; }
      // A 429 was turned away before any work was done, so repeating it is safe for every method.
      const again = error.retryable && (repeatable || error.code === 'RATE_LIMITED');
      if (!again || attempt >= this.#o.attempts || (waitMs ?? 0) > 60_000) throw error;
      await this.#o.sleep(waitMs ?? Math.random() * Math.min(20_000, 500 * 2 ** attempt), r.signal);
    }
  }

  async #once(method: string, url: URL, r: HttpRequest, repeatable: boolean, asked = false): Promise<
    { answer: { status: number; headers: Headers; text: string }; error?: never; waitMs?: never }
    | { answer?: never; error: SkyrigError; waitMs: number | undefined }> {
    const auth = await this.#o.authorize({ method, url });
    const timeout = AbortSignal.timeout(this.#o.timeoutMs);
    try {
      const body = r.json === undefined ? r.body : JSON.stringify(r.json);
      const res = await this.#o.fetch(url, {
        method, redirect: 'manual',
        signal: r.signal ? AbortSignal.any([timeout, r.signal]) : timeout,
        headers: { accept: 'application/json', 'user-agent': 'skyrig', ...(r.json === undefined ? {} : { 'content-type': 'application/json' }), ...r.headers, ...auth },
        ...(body === undefined ? {} : { body: body as BodyInit }),
      });
      const text = await readLimited(res);
      if (res.ok) return { answer: { status: res.status, headers: res.headers, text } };
      if (res.status === 401 && !asked && this.#o.challenge?.(res.headers.get('www-authenticate') ?? '')) return await this.#once(method, url, r, repeatable, true);
      const [code, say, retryable] = byStatus(res.status);
      return { error: this.#error(code, say, retryable, { status: res.status, ...this.#upstream(text) }), waitMs: retryAfter(res.headers) };
    } catch (e) {
      if (e instanceof SkyrigError) throw e;
      if (r.signal?.aborted) throw new SkyrigError('OPERATION_CANCELLED', 'Stopped.', { provider: this.#o.provider });
      const say = timeout.aborted ? 'did not answer in time' : 'could not be reached';
      return { error: this.#error('PROVIDER_UNAVAILABLE', say, true, repeatable ? {} : { outcome: 'unknown' }), waitMs: undefined };
    }
  }

  #upstream(text: string): Record<string, unknown> {
    try {
      const c = this.#o.errorCode?.(JSON.parse(text));
      return (typeof c === 'string' || typeof c === 'number') && /^[\w.-]{1,64}$/.test(String(c)) ? { upstreamCode: c } : {};
    } catch { return {}; }
  }
  #error(code: ErrorCode, say: string, retryable: boolean, details: Record<string, unknown>): SkyrigError {
    return new SkyrigError(code, `${this.#o.provider} ${say}.`, { provider: this.#o.provider, retryable, details });
  }
}

function retryAfter(h: Headers): number | undefined {
  const v = h.get('retry-after');
  if (!v) return undefined;
  const ms = /^\d+$/.test(v) ? Number(v) * 1000 : Date.parse(v) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : undefined;
}
async function readLimited(res: Response): Promise<string> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const p of res.body ?? []) {
    size += (p as Uint8Array).length;
    if (size > MAX_BODY) throw new SkyrigError('PROVIDER_UNAVAILABLE', 'The answer is far too long.');
    parts.push(p as Uint8Array);
  }
  return Buffer.concat(parts).toString('utf8');
}
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const t = setTimeout(end, ms);
    function end() { clearTimeout(t); signal?.removeEventListener('abort', end); done(); }
    signal?.addEventListener('abort', end, { once: true });
  });
}
