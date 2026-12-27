import { createHash, randomBytes } from 'node:crypto';

/** HTTP Digest (RFC 7616) with qop=auth: the private key itself never travels. */
export class Digest {
  readonly #user: string; readonly #password: string;
  #asked: { realm: string; nonce: string; opaque: string | undefined; algorithm: string; hash: string } | undefined;
  #count = 0;
  constructor(user: string, password: string) { this.#user = user; this.#password = password; }

  readonly challenge = (header: string): boolean => {
    if (!/^digest\s/i.test(header)) return false;
    const v = Object.fromEntries([...header.slice(7).matchAll(/(\w+)=(?:"((?:[^"\\]|\\.)*)"|([^\s,]+))/g)].map((m) => [m[1]!.toLowerCase(), m[2] ?? m[3] ?? '']));
    const algorithm = v['algorithm'] ?? 'MD5';
    const hash = { 'MD5': 'md5', 'SHA-256': 'sha256' }[algorithm.toUpperCase()];
    if (!hash || !v['nonce'] || v['realm'] === undefined || !(v['qop'] ?? '').split(',').some((q) => q.trim() === 'auth')) return false;
    this.#asked = { realm: v['realm'], nonce: v['nonce'], opaque: v['opaque'], algorithm, hash };
    this.#count = 0;
    return true;
  };
  readonly authorize = async ({ method, url }: { method: string; url: URL }): Promise<Record<string, string>> => {
    const a = this.#asked;
    if (!a) return {};
    const h = (s: string) => createHash(a.hash).update(s).digest('hex');
    const uri = url.pathname + url.search;
    const nc = (++this.#count).toString(16).padStart(8, '0');
    const cnonce = randomBytes(16).toString('hex');
    const response = h(`${h(`${this.#user}:${a.realm}:${this.#password}`)}:${a.nonce}:${nc}:${cnonce}:auth:${h(`${method}:${uri}`)}`);
    return { authorization: `Digest username="${this.#user}", realm="${a.realm}", nonce="${a.nonce}", uri="${uri}", algorithm=${a.algorithm}, qop=auth, nc=${nc}, cnonce="${cnonce}", response="${response}"${a.opaque === undefined ? '' : `, opaque="${a.opaque}"`}` };
  };
}
