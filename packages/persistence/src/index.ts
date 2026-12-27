import { DatabaseSync } from 'node:sqlite';
import { SkyrigError, canMove, type OperationState } from '@skyrig/contracts';
import { MIGRATIONS } from './migrations.ts';

export class Store {
  readonly db: DatabaseSync;

  constructor(path: string, migrations: readonly string[] = MIGRATIONS) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    try {
      this.#migrate(migrations);
    } catch (e) {
      this.db.close();
      throw e;
    }
  }

  /** Runs everything or nothing. The write lock is taken at once, so two processes cannot both decide on old numbers. */
  tx<T>(work: () => T): T {
    if (this.db.isTransaction) return work();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = work();
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw e;
    }
  }

  get version(): number {
    return Number(this.db.prepare('PRAGMA user_version').get()?.['user_version'] ?? 0);
  }

  /** Moves an operation on, but only if it still is where the caller believes it to be. */
  moveOperation(id: string, from: OperationState, to: OperationState): void {
    if (!canMove(from, to)) throw new SkyrigError('RESOURCE_CONFLICT', `An operation cannot go from ${from} to ${to}.`);
    this.tx(() => {
      const now = new Date().toISOString();
      const { changes } = this.db.prepare('UPDATE operations SET state = ?, updated_at = ? WHERE id = ? AND state = ?').run(to, now, id, from);
      if (Number(changes) !== 1) throw new SkyrigError('RESOURCE_CONFLICT', 'The operation has moved on in the meantime.');
      this.db.prepare('INSERT INTO operation_events (operation_id, at, kind, message) VALUES (?, ?, ?, ?)').run(id, now, 'state', to);
    });
  }

  close(): void { this.db.close(); }

  #migrate(migrations: readonly string[]): void {
    if (this.version > migrations.length) {
      throw new SkyrigError('INVALID_CONFIGURATION', 'This data was written by a newer Skyrig. Please update Skyrig first.');
    }
    this.tx(() => {
      for (let v = this.version; v < migrations.length; v++) this.db.exec(`${migrations[v]}; PRAGMA user_version = ${v + 1};`);
    });
  }
}
