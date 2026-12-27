import { ERROR_CODES, SkyrigError, type Envelope, type ErrorCode } from '@skyrig/contracts';

/** What the command line and the MCP server use. It can do what its key can do, and no more. */
export class SkyrigClient {
  readonly url: string;
  readonly #key: string | undefined;
  constructor(url: string, key?: string) { this.url = url.replace(/\/$/, ''); this.#key = key; }

  get<T = unknown>(path: string): Promise<T> { return this.#send<T>('GET', path); }
  post<T = unknown>(path: string, body: unknown = {}, headers: Record<string, string> = {}): Promise<T> { return this.#send<T>('POST', path, body, headers); }

  async #send<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
    let reply: Response;
    let answer: Envelope<T>;
    try {
      reply = await fetch(`${this.url}/api/v1${path}`, {
        method, redirect: 'error', signal: AbortSignal.timeout(60_000),
        headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(this.#key ? { authorization: `Bearer ${this.#key}` } : {}), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      answer = await reply.json() as Envelope<T>;
    } catch (cause) {
      throw new SkyrigError('PROVIDER_UNAVAILABLE', 'Skyrig is not running. Start it with: skyrig start', { retryable: true, cause });
    }
    if (answer.success) return answer.data;
    const { code, message, retryable, details, provider } = answer.error;
    throw new SkyrigError(ERROR_CODES.includes(code) ? code : ('INTERNAL_ERROR' as ErrorCode), message, { retryable, details, ...(provider ? { provider } : {}) });
  }
}
export const part = (id: string): string => encodeURIComponent(id);
