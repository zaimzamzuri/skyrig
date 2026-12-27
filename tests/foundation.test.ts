import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Logger, Redactor } from '@skyrig/logging';
import { Store } from '@skyrig/persistence';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'skyrig-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const T = '2026-12-27T14:00:00.000Z';

function withOperation(s: Store) {
  s.db.exec(`INSERT INTO projects VALUES ('p','shop','${T}','${T}');
    INSERT INTO blueprints VALUES ('b','stack',1,1,'${T}','${T}'); INSERT INTO blueprint_versions VALUES ('b',1,'x','{}','${T}');
    INSERT INTO plans VALUES ('pl','p','b',1,'h','{}','${T}','${T}');
    INSERT INTO operations (id,project_id,plan_id,actor,state,input_hash,idempotency_key,created_at,updated_at) VALUES ('o','p','pl','me','QUEUED','h','k','${T}','${T}');`);
}

describe('store', () => {
  it('keeps its data and does not migrate twice', () => {
    const f = join(dir, 'a.db');
    const a = new Store(f); withOperation(a); const v = a.version; a.close();
    const b = new Store(f);
    expect(b.version).toBe(v);
    expect(b.db.prepare('SELECT name FROM projects').all()).toEqual([{ name: 'shop' }]);
    b.close();
  });
  it('takes back a migration that breaks half way', () => {
    const f = join(dir, 'a.db');
    new Store(f, ['CREATE TABLE a (x)']).close();
    expect(() => new Store(f, ['CREATE TABLE a (x)', 'CREATE TABLE b (x); NOT SQL'])).toThrow();
    const s = new Store(f, ['CREATE TABLE a (x)']);
    expect(s.version).toBe(1);
    expect(s.db.prepare("SELECT name FROM sqlite_master WHERE name = 'b'").all()).toEqual([]);
    s.close();
  });
  it('refuses data from a newer version', () => {
    const f = join(dir, 'a.db');
    new Store(f, ['CREATE TABLE a (x)', 'CREATE TABLE b (x)']).close();
    expect(() => new Store(f, ['CREATE TABLE a (x)'])).toThrow(/newer Skyrig/);
  });
  it('lets only one of two workers take an operation', () => {
    const f = join(dir, 'a.db');
    const a = new Store(f); withOperation(a); const b = new Store(f);
    a.moveOperation('o', 'QUEUED', 'RUNNING');
    expect(() => b.moveOperation('o', 'QUEUED', 'RUNNING')).toThrow(/moved on/);
    expect(() => a.moveOperation('o', 'RUNNING', 'SUCCEEDED')).toThrow(/cannot go/);
    expect(b.db.prepare('SELECT count(*) n FROM operation_events').get()).toEqual({ n: 1 });
    a.close(); b.close();
  });
  it('never changes plans, blueprint versions or the audit log', () => {
    const s = new Store(':memory:'); withOperation(s);
    s.db.exec(`INSERT INTO audit_events (at,actor,action,outcome,request_id,details) VALUES ('${T}','me','x','ok','r','{}')`);
    for (const q of ["UPDATE plans SET hash='z'", "UPDATE blueprint_versions SET original='z'", "UPDATE audit_events SET actor='z'", 'DELETE FROM audit_events']) {
      expect(() => s.db.exec(q), q).toThrow(/never changes/);
    }
    s.close();
  });
  it('allows one open approval for a plan', () => {
    const s = new Store(':memory:'); withOperation(s);
    const add = (id: string) => s.db.prepare("INSERT INTO approvals VALUES (?, 'pl', 'h', 'me', ?, NULL)").run(id, T);
    add('1');
    expect(() => add('2')).toThrow(/UNIQUE/);
    s.close();
  });
});

describe('redaction', () => {
  const r = new Redactor();
  r.learn('s3cr3t/value+1');
  it.each([
    ['a learned secret', 'got s3cr3t/value+1 back'], ['its form in an address', 'x?k=s3cr3t%2Fvalue%2B1'],
    ['a password in an address', 'postgresql://owner:npg_abc123@host/db'], ['a bearer token', 'Authorization: Bearer abcdefgh12345678'],
    ['a Cloudflare token', 'cfut_abcdefghijkl'], ['a private key', '-----BEGIN PRIVATE KEY-----\nabc123\n-----END PRIVATE KEY-----'],
  ])('hides %s', (_, input) => {
    const out = r.text(input);
    expect(out).toContain('[hidden]');
    expect(out).not.toMatch(/s3cr3t|npg_abc123|abcdefgh|abc123/);
  });
  it('hides by name, keeps references and survives loops', () => {
    const o: Record<string, unknown> = { password: 'x', apiKey: 'y', credentialRef: 'vault:1', nested: [{ client_secret: 'z' }] };
    o['self'] = o;
    expect(r.value(o)).toEqual({ password: '[hidden]', apiKey: '[hidden]', credentialRef: 'vault:1', nested: [{ client_secret: '[hidden]' }], self: '[circular]' });
  });
  it('writes one clean line, and fields cannot fake the level', () => {
    let out = '';
    new Logger(new Writable({ write(c, _e, done) { out += c; done(); } }), r).log('warn', 'saw s3cr3t/value+1', { level: 'info', token: 't' });
    expect(out.trim().split('\n')).toHaveLength(1);
    expect(JSON.parse(out)).toMatchObject({ level: 'warn', message: 'saw [hidden]', token: '[hidden]' });
  });
});
