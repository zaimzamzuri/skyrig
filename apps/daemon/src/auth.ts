import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { SkyrigError } from '@skyrig/contracts';
import type { Actor } from '@skyrig/core';
import type { Store } from '@skyrig/persistence';

export interface Who extends Actor { projectId: string | null }
const SESSION_MS = 12 * 3600_000;
const digest = (t: string) => createHash('sha256').update(t).digest('hex');
const stretch = (pass: string, salt: Buffer) => new Promise<Buffer>((ok, no) =>
  scrypt(pass.normalize('NFKC'), salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? no(e) : ok(k))));

/**
 * The owner signs in with a passphrase that is stored nowhere. Programs get keys of their own, and
 * those can never be owners. So a coding agent on this computer can ask for an approval, not give one.
 */
export class Auth {
  readonly #store: Store;
  readonly #sessions = new Map<string, number>();
  readonly #now: () => number;
  #failed = 0;
  #lockedUntil = 0;
  constructor(store: Store, now: () => number = Date.now) { this.#store = store; this.#now = now; }

  get isSetUp(): boolean { return this.#stored() !== undefined; }
  #stored(): { salt: string; key: string } | undefined {
    const r = this.#store.db.prepare("SELECT value FROM settings WHERE key = 'owner'").get() as { value: string } | undefined;
    return r && JSON.parse(r.value);
  }
  async setUp(passphrase: string): Promise<string> {
    if (passphrase.length < 10) throw new SkyrigError('VALIDATION_FAILED', 'Please use at least 10 characters.');
    const salt = randomBytes(16);
    const key = await stretch(passphrase, salt);
    const r = this.#store.db.prepare("INSERT INTO settings VALUES ('owner', ?) ON CONFLICT DO NOTHING").run(JSON.stringify({ salt: salt.toString('hex'), key: key.toString('hex') }));
    if (Number(r.changes) !== 1) throw new SkyrigError('PERMISSION_DENIED', 'Skyrig has an owner already.');
    return this.#open();
  }
  async signIn(passphrase: string): Promise<string> {
    const s = this.#stored();
    if (!s) throw new SkyrigError('USER_ACTION_REQUIRED', 'Please set up Skyrig first.');
    if (this.#now() < this.#lockedUntil) throw new SkyrigError('RATE_LIMITED', 'Too many wrong tries. Please wait a minute.', { retryable: true });
    // Counted before the slow check, so that many tries at once cannot slip past the limit.
    if (++this.#failed >= 5) { this.#lockedUntil = this.#now() + 60_000; this.#failed = 0; }
    const ok = timingSafeEqual(await stretch(passphrase, Buffer.from(s.salt, 'hex')), Buffer.from(s.key, 'hex'));
    if (!ok) throw new SkyrigError('AUTH_REQUIRED', 'This is not the right passphrase.');
    this.#failed = 0; this.#lockedUntil = 0;
    return this.#open();
  }
  #open(): string {
    const t = randomBytes(32).toString('base64url');
    this.#sessions.set(digest(t), this.#now() + SESSION_MS);
    return t;
  }
  signOut(token: string): void { this.#sessions.delete(digest(token)); }
  session(token: string): Who | null {
    const h = digest(token);
    const until = this.#sessions.get(h);
    if (until === undefined) return null;
    if (until <= this.#now()) { this.#sessions.delete(h); return null; }
    return { id: 'owner', role: 'owner', projectId: null };
  }

  /** The key is shown once; only its fingerprint is kept. */
  createKey(label: string, role: 'agent' | 'reader', projectId: string | null): { id: string; key: string } {
    const key = `sky_${randomBytes(32).toString('base64url')}`;
    const id = randomBytes(8).toString('hex');
    this.#store.db.prepare('INSERT INTO api_credentials VALUES (?,?,?,?,?,?,NULL)').run(id, label, digest(key), role, projectId, new Date(this.#now()).toISOString());
    return { id, key };
  }
  revokeKey(id: string): void {
    const r = this.#store.db.prepare('UPDATE api_credentials SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(new Date(this.#now()).toISOString(), id);
    if (Number(r.changes) !== 1) throw new SkyrigError('RESOURCE_NOT_FOUND', 'There is no such key.');
  }
  keyHolder(key: string): Who | null {
    const r = this.#store.db.prepare('SELECT id, role, project_id FROM api_credentials WHERE token_hash = ? AND revoked_at IS NULL').get(digest(key)) as { id: string; role: 'agent' | 'reader'; project_id: string | null } | undefined;
    return r ? { id: `key:${r.id}`, role: r.role === 'agent' ? 'agent' : 'reader', projectId: r.project_id } : null;
  }
}
