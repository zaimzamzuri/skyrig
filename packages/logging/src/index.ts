import type { Writable } from 'node:stream';

const HIDDEN = '[hidden]';
const SECRET_KEY = /(pass(word|wd)?|secret|token|api[-_]?key|private[-_]?key|authorization|cookie|credential|connection[-_]?uri|dsn)$/i;
/** Names that end like a secret but only point to one. */
const REFERENCE_KEY = /(ref|refs|id|name)$/i;
const PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bBearer\s+[\w.~+/=-]{8,}/gi,
  /\bcf[ua]t_[\w-]{8,}/g,
  /\bnapi_[\w-]{8,}/g,
  /\bya29\.[\w.-]{8,}/g,
  /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g,
];

/** Takes secrets out of anything that is logged, stored or shown. */
export class Redactor {
  readonly #known = new Set<string>();

  /** Short values would blank out ordinary words, so they are left to the key names and patterns. */
  learn(secret: string): void {
    if (secret.length < 8) return;
    this.#known.add(secret);
    this.#known.add(encodeURIComponent(secret));
    this.#known.add(JSON.stringify(secret).slice(1, -1));
  }

  text(input: string): string {
    let out = input;
    for (const s of [...this.#known].sort((a, b) => b.length - a.length)) out = out.replaceAll(s, HIDDEN);
    out = out.replace(/([a-z][a-z0-9+.-]*:\/\/[^\s:/@]*):[^\s@/]+@/gi, `$1:${HIDDEN}@`);
    for (const p of PATTERNS) out = out.replace(p, HIDDEN);
    return out;
  }

  value(input: unknown, seen: ReadonlySet<object> = new Set()): unknown {
    if (typeof input === 'string') return this.text(input);
    if (typeof input === 'bigint') return input.toString();
    if (input === null || typeof input !== 'object') return input;
    if (seen.has(input)) return '[circular]';
    const inside = new Set(seen).add(input);
    if (input instanceof Error) return { name: input.name, message: this.text(input.message) };
    if (input instanceof Date) return input.toISOString();
    if (Array.isArray(input)) return input.map((v) => this.value(v, inside));
    return Object.fromEntries(Object.entries(input).map(([k, v]) => [
      this.text(k),
      SECRET_KEY.test(k) && !REFERENCE_KEY.test(k) && v !== null && v !== undefined ? HIDDEN : this.value(v, inside),
    ]));
  }
}

export type Level = 'debug' | 'info' | 'warn' | 'error';
const RANK: Record<Level, number> = { debug: 0, info: 1, warn: 2, error: 3 };

export class Logger {
  readonly #out: Writable;
  readonly #redactor: Redactor;
  readonly #min: Level;
  constructor(out: Writable, redactor: Redactor, min: Level = 'info') {
    this.#out = out;
    this.#redactor = redactor;
    this.#min = min;
  }
  log(level: Level, message: string, fields: Record<string, unknown> = {}): void {
    if (RANK[level] < RANK[this.#min]) return;
    const clean = this.#redactor.value(fields) as Record<string, unknown>;
    this.#out.write(`${JSON.stringify({ ...clean, time: new Date().toISOString(), level, message: this.#redactor.text(message) })}\n`);
  }
}
