import { randomUUID } from 'node:crypto';
import { SkyrigError } from '@skyrig/contracts';
import type { Redactor } from '@skyrig/logging';

/** Where secrets live. The database only ever holds the reference. */
export interface Vault {
  put(ref: string, secret: string): Promise<void>;
  get(ref: string): Promise<string>;
  delete(ref: string): Promise<void>;
}

export interface SecretEntry {
  read(): Promise<Uint8Array | null>;
  write(value: Uint8Array): Promise<void>;
  remove(): Promise<void>;
}
export type EntryOpener = (account: string) => SecretEntry;

export const newRef = (kind: string): string => `${kind}:${randomUUID()}`;
const REF = /^[a-z][a-z0-9-]{0,30}:[0-9a-f-]{36}$/;
/** Windows keeps at most 2,560 bytes in one entry; a Google key file can be longer, so long secrets are cut. */
const PART = 2000;
const HEAD = /^skyrig1:([0-9a-f-]{36}):(\d{1,3})$/;

export class OsVault implements Vault {
  readonly #open: EntryOpener;
  readonly #redactor: Redactor;
  constructor(open: EntryOpener, redactor: Redactor) { this.#open = open; this.#redactor = redactor; }

  /** The head is written last: a write cut short leaves the old secret in place. */
  async put(ref: string, secret: string): Promise<void> {
    check(ref);
    if (secret === '') throw new SkyrigError('VALIDATION_FAILED', 'An empty secret cannot be saved.');
    this.#redactor.learn(secret);
    const old = await this.#head(ref);
    const bytes = new TextEncoder().encode(secret);
    const next = { gen: randomUUID(), parts: Math.ceil(bytes.length / PART) };
    if (next.parts > 100) throw new SkyrigError('VALIDATION_FAILED', 'This secret is too long.');
    try {
      for (let i = 0; i < next.parts; i++) await this.#part(ref, next.gen, i).write(bytes.slice(i * PART, (i + 1) * PART));
      await this.#open(ref).write(new TextEncoder().encode(`skyrig1:${next.gen}:${next.parts}`));
    } catch (e) {
      await this.#drop(ref, next).catch(() => undefined);
      throw new SkyrigError('INTERNAL_ERROR', 'The key store of this computer did not accept the secret.', { cause: e });
    }
    if (old) await this.#drop(ref, old).catch(() => undefined);
  }

  async get(ref: string): Promise<string> {
    check(ref);
    const head = await this.#head(ref);
    if (!head) throw missing();
    const parts: Uint8Array[] = [];
    for (let i = 0; i < head.parts; i++) {
      const p = await this.#part(ref, head.gen, i).read();
      if (!p) throw missing();
      parts.push(p);
    }
    const secret = Buffer.concat(parts).toString('utf8');
    this.#redactor.learn(secret);
    return secret;
  }

  async delete(ref: string): Promise<void> {
    check(ref);
    const head = await this.#head(ref);
    if (!head) return;
    await this.#open(ref).remove();
    await this.#drop(ref, head);
  }

  #part(ref: string, gen: string, i: number): SecretEntry { return this.#open(`${ref}/${gen}/${i}`); }
  async #drop(ref: string, h: { gen: string; parts: number }): Promise<void> {
    for (let i = 0; i < h.parts; i++) await this.#part(ref, h.gen, i).remove();
  }
  async #head(ref: string): Promise<{ gen: string; parts: number } | null> {
    const raw = await this.#open(ref).read();
    if (!raw) return null;
    const m = HEAD.exec(Buffer.from(raw).toString('utf8'));
    if (!m) throw new SkyrigError('INVALID_CONFIGURATION', 'An entry in the key store is damaged. Please connect the account again.');
    return { gen: m[1]!, parts: Number(m[2]) };
  }
}

const missing = () => new SkyrigError('USER_ACTION_REQUIRED', 'The secret is not in the key store of this computer. Please connect the account again.');
const check = (ref: string) => { if (!REF.test(ref)) throw new SkyrigError('VALIDATION_FAILED', 'This is not a secret reference.'); };

/** For tests only: forgets everything when the program ends. */
export function memoryEntries(store = new Map<string, Uint8Array>()): EntryOpener {
  return (a) => ({
    read: async () => store.get(a) ?? null,
    write: async (v) => { store.set(a, v.slice()); },
    remove: async () => { store.delete(a); },
  });
}

/** Windows Credential Manager, the macOS Keychain or the Secret Service of Linux. */
export async function osEntries(service = 'Skyrig'): Promise<EntryOpener> {
  const { AsyncEntry } = await import('@napi-rs/keyring');
  return (account) => {
    const e = new AsyncEntry(service, account);
    return {
      read: async () => { const v = await e.getSecret(); return v ? Uint8Array.from(v) : null; },
      write: (v) => e.setSecret(v),
      remove: async () => { await e.deleteCredential(); },
    };
  };
}
