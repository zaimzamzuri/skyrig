import { execFileSync } from 'node:child_process';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { inspect, pack } from '@skyrig/artifacts';
import { google } from '@skyrig/provider-google';
import type { ComputeSpec, Context } from '@skyrig/provider-sdk';

let dir: string; let server: Server | undefined;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'skyrig-')); });
afterEach(() => { server?.closeAllConnections(); server?.close(); server = undefined; rmSync(dir, { recursive: true, force: true }); });
const put = (path: string, text: string) => { mkdirSync(join(dir, 'app', path, '..'), { recursive: true }); writeFileSync(join(dir, 'app', path), text); };

describe('packing an app', () => {
  it('leaves secrets and tools at home, and packs what tar can read', () => {
    const long = `src/${'deep/'.repeat(25)}ünï.php`;
    put('index.php', '<?php echo 1;'); put('.env', 'APP_KEY=secret'); put('.env.production', 'x'); put('.env.example', 'APP_KEY='); put('certs/site.key', 'k');
    put('my-service-account.json', '{}'); put('node_modules/x/index.js', 'x'); put('.git/config', 'x'); put(long, 'deep');
    const i = inspect(join(dir, 'app'));
    expect(i).toMatchObject({ runtime: 'php', hasDockerfile: false, files: 3 });
    expect(i.leftOut.sort()).toEqual(['.env', '.env.production', 'certs/site.key', 'my-service-account.json']);
    writeFileSync(join(dir, 'a.tgz'), pack(i.directory, i.digest));
    mkdirSync(join(dir, 'out'));
    execFileSync('tar', ['-xzf', 'a.tgz', '-C', 'out'], { cwd: dir });
    expect(readFileSync(join(dir, 'out', long), 'utf8')).toBe('deep');
    expect(readFileSync(join(dir, 'out', '.env.example'), 'utf8')).toBe('APP_KEY=');
  });
  it('stops when the app was changed after the plan', () => {
    put('index.php', '1');
    const i = inspect(join(dir, 'app'));
    put('index.php', '2');
    expect(() => pack(i.directory, i.digest)).toThrow(/changed after this plan/);
  });
  it('tells the builder how an app starts, and sends the names of its settings without what they hold', () => {
    put('public/index.php', '<?php'); put('composer.json', '{"require":{"symfony/framework-bundle":"8.*"}}'); put('.env', 'SHOP_TOKEN=very-secret\nDATABASE_URL="mysql://me:very-secret@db/x"\n');
    const i = inspect(join(dir, 'app'));
    expect(i).toMatchObject({ framework: 'Symfony', needs: ['APP_SECRET', 'SHOP_TOKEN'], leftOut: ['.env'] });
    writeFileSync(join(dir, 'a.tgz'), pack(i.directory, i.digest)); mkdirSync(join(dir, 'out'));
    execFileSync('tar', ['-xzf', 'a.tgz', '-C', 'out'], { cwd: dir });
    const sent = readFileSync(join(dir, 'out', '.env'), 'utf8');
    expect(sent).toMatch(/^SHOP_TOKEN=$/m); expect(sent).not.toContain('very-secret'); expect(sent.match(/^DATABASE_URL=/gm)).toHaveLength(1);
    expect(statSync(join(dir, 'out', 'composer.json')).mtime.getUTCFullYear()).toBeGreaterThan(2020);
  });
  it('brings a Dockerfile for Ruby, unless the app has its own', () => {
    put('config.ru', 'run App'); put('Gemfile', 'gem "sinatra"\ngem "puma"\n'); put('.ruby-version', 'ruby-3.4.1\n');
    const i = inspect(join(dir, 'app'));
    expect(i).toMatchObject({ framework: 'Sinatra', runtime: 'ruby', hasDockerfile: true, added: true });
    writeFileSync(join(dir, 'a.tgz'), pack(i.directory, i.digest)); mkdirSync(join(dir, 'out'));
    execFileSync('tar', ['-xzf', 'a.tgz', '-C', 'out'], { cwd: dir });
    expect(readFileSync(join(dir, 'out', 'Dockerfile'), 'utf8')).toContain('FROM ruby:3.4.1-slim');
    expect(readFileSync(join(dir, 'out', 'skyrig-start.sh'), 'utf8')).toContain('exec bundle exec puma');
    put('Dockerfile', 'FROM scratch'); const own = inspect(join(dir, 'app')); expect(own.added).toBeUndefined(); rmSync(join(dir, 'out'), { recursive: true }); mkdirSync(join(dir, 'out'));
    writeFileSync(join(dir, 'a.tgz'), pack(own.directory, own.digest)); execFileSync('tar', ['-xzf', 'a.tgz', '-C', 'out'], { cwd: dir });
    expect(readFileSync(join(dir, 'out', 'Dockerfile'), 'utf8')).toBe('FROM scratch');
  });
  it('takes only the folder of an app', () => {
    expect(() => inspect(homedir())).toThrow(/not the folder of one app/);
    expect(() => inspect('relative')).toThrow(/full path/);
    expect(() => inspect(dir)).toThrow(/No app was found/);
  });
});

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const keyFile = JSON.stringify({ type: 'service_account', project_id: 'my-project-1', client_email: 'skyrig@my-project-1.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });

/** A local copy of the parts of Google's APIs that Skyrig uses, written after their official descriptions. */
async function cloud(o: { failBuild?: boolean; failJob?: boolean } = {}) {
  const jobs = new Map<string, any>(); const clocks = new Map<string, any>(); const runs: any[] = []; let looks = 0;
  const seen: string[] = []; const secrets = new Map<string, any>(); const services = new Map<string, any>(); const builds: any[] = [];
  let repo = false; let bucket = false; let enabled = false; let polls = 0; let versions = 0; let upload: Buffer | undefined; const logins: any[] = [];
  server = createServer(async (q, r) => {
    const parts: Buffer[] = []; for await (const c of q) parts.push(c as Buffer);
    const raw = Buffer.concat(parts); const u = new URL(q.url!, 'http://x'); const [, host, ...rest] = u.pathname.split('/'); const path = rest.join('/');
    seen.push(`${q.method} ${host}/${path}`);
    const say = (status: number, body: unknown) => { r.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body)); };
    const no = () => say(404, { error: { status: 'NOT_FOUND', message: 'x' } });
    if (host === 'oauth2') {
      const [h, p, s] = new URLSearchParams(raw.toString()).get('assertion')!.split('.');
      if (!createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, s!, 'base64url')) return say(400, { error: 'invalid_grant' });
      logins.push(JSON.parse(Buffer.from(p!, 'base64url').toString()));
      return say(200, { access_token: 'ya29.token-for-tests', expires_in: 3600 });
    }
    if (q.headers.authorization !== 'Bearer ya29.token-for-tests') return say(401, { error: { status: 'UNAUTHENTICATED' } });
    if (q.headers['content-type'] === 'application/gzip') { upload = raw; return say(200, {}); }
    const body = raw.length ? JSON.parse(raw.toString()) : undefined;
    if (path.includes('/operations/')) return say(200, path.includes('build') && o.failBuild ? { name: 'operations/build', done: true, error: { code: 2, message: 'log with secrets' } } : { name: path.replace(/^v\d\//, ''), done: ++polls % 2 === 0 });
    if (path.endsWith('services:batchGet')) return say(200, { services: u.searchParams.getAll('names').map((name) => ({ name, state: enabled ? 'ENABLED' : 'DISABLED' })) });
    if (path.endsWith('services:batchEnable')) { enabled = true; return say(200, { name: 'operations/enable' }); }
    if (host === 'serviceusage') return say(200, {});
    if (host === 'artifactregistry') { if (q.method === 'POST') { repo = true; return say(200, { name: 'projects/p/locations/l/operations/repo' }); } return repo ? say(200, {}) : no(); }
    if (host === 'storage') { if (q.method === 'POST') { bucket = true; return say(200, {}); } if (q.method === 'DELETE') return say(200, {}); return bucket ? say(200, {}) : no(); }
    if (host === 'cloudresourcemanager') return say(200, { name: 'projects/4242' });
    if (host === 'secretmanager') {
      const id = u.searchParams.get('secretId') ?? path.split('/')[4]!.split(':')[0]!;
      if (path.endsWith(':addVersion')) return say(200, { name: `projects/4242/secrets/${id}/versions/${++versions}` });
      if (path.endsWith(':setIamPolicy')) { secrets.get(id).policy = body.policy; return say(200, {}); }
      if (q.method === 'GET') return secrets.has(id) ? say(200, secrets.get(id)) : no();
      secrets.set(id, { ...secrets.get(id), ...body }); return say(200, {});
    }
    if (path.endsWith('builds:submit')) { builds.push(body); return say(200, { buildOperation: { name: 'operations/build' } }); }
    if (host === 'cloudscheduler') { if (q.method === 'GET') return clocks.has(path) ? say(200, {}) : no(); clocks.set(q.method === 'POST' ? body.name.replace(/^/, 'v1/') : path, body); return say(200, {}); }
    if (host === 'run' && path.includes('/jobs')) {
      if (path.includes('/executions/')) return say(200, ++looks % 3 ? {} : { completionTime: 'x', ...(o.failJob ? { failedCount: 1 } : { succeededCount: 1 }) });
      if (path.endsWith(':run')) { runs.push(body); return say(200, { name: 'operations/run', metadata: { name: `${path.replace('v2/', '').replace(':run', '')}/executions/e1` } }); }
      if (path.endsWith(':setIamPolicy')) return say(200, {});
      if (q.method === 'GET') return jobs.has(path) ? say(200, jobs.get(path)) : no();
      jobs.set(q.method === 'POST' ? `${path}/${u.searchParams.get('jobId')}` : path, body); return say(200, { name: 'projects/p/locations/l/operations/job' });
    }
    if (host === 'run') {
      if (q.method === 'GET') return services.has(path) ? say(200, services.get(path)) : path.endsWith('/services') ? say(200, { services: [...services.values()] }) : no();
      const name = q.method === 'POST' ? `${path}/${u.searchParams.get('serviceId')}` : path;
      const n = (services.get(name)?.n ?? 0) + 1;
      services.set(name, { ...services.get(name), ...body, n, name: name.replace('v2/', ''), etag: `e${n}`, uri: 'https://shop.a.run.test', latestReadyRevision: `${name}/revisions/shop-0000${n}`, terminalCondition: { state: 'CONDITION_SUCCEEDED' } });
      return say(200, { name: 'projects/p/locations/l/operations/deploy' });
    }
    return no();
  });
  await new Promise<void>((ok) => server!.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { jobs, clocks, runs, seen, secrets, services, builds, logins, upload: () => upload, versions: () => versions, adapter: google({ baseUrl: (h) => `${url}/${h}`, sleep: async () => undefined }), ctx: { accountId: 'my-project-1', secret: keyFile } as Context };
}
const spec = (more: Partial<ComputeSpec> = {}): ComputeSpec => ({ name: 'shop-production-a1b2c3', region: 'singapore', image: 'example/app:1', env: { APP_ENV: 'production' }, secretEnv: { DB_HOST: 'db.test', DB_PASSWORD: 'pw-one' }, memoryMiB: 512, maxInstances: 1, scaleToZero: true, ...more });

describe('Google Cloud Run', () => {
  it('signs in with the key file, and refuses anything else', async () => {
    const w = await cloud();
    expect(await w.adapter.authenticate({ secret: keyFile })).toEqual([{ externalId: 'my-project-1', label: 'my-project-1', billing: 'unknown' }]);
    expect(w.logins[0]).toMatchObject({ iss: 'skyrig@my-project-1.iam.gserviceaccount.com', aud: 'https://oauth2.googleapis.com/token' });
    await expect(w.adapter.authenticate({ secret: '{"project_id":"x"}' })).rejects.toThrow(/not a key file/);
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
    await expect(w.adapter.authenticate({ secret: JSON.stringify({ ...JSON.parse(keyFile), private_key: other }) })).rejects.toMatchObject({ code: 'CREDENTIAL_EXPIRED' });
  });
  it('builds the folder at Google and starts it so that it sleeps when nobody comes', async () => {
    const w = await cloud();
    put('index.php', '<?php echo 1;');
    const i = inspect(join(dir, 'app'));
    const { image: _, ...rest } = spec();
    const d = await w.adapter.compute!.deploy(w.ctx, { ...rest, source: { digest: i.digest, hasDockerfile: false, pack: async () => pack(i.directory, i.digest) } });
    expect(d).toMatchObject({ url: 'https://shop.a.run.test', revision: 'shop-00001' });
    expect(w.upload()!.subarray(0, 2).toString('hex')).toBe('1f8b');
    expect(w.builds[0]).toMatchObject({ buildpackBuild: {}, imageUri: expect.stringContaining('asia-southeast1-docker.pkg.dev/my-project-1/skyrig/') });
    expect(w.seen.some((s) => s.startsWith('DELETE storage/'))).toBe(true);
    const [s] = [...w.services.values()];
    expect(s.template.scaling).toEqual({ minInstanceCount: 0, maxInstanceCount: 1 });
    expect(s.template.containers[0].resources).toMatchObject({ cpuIdle: true, limits: { memory: '512Mi' } });
  });
  it('puts passwords into the secret store only, and pays for no needless versions', async () => {
    const w = await cloud();
    await w.adapter.compute!.deploy(w.ctx, spec());
    const env = [...w.services.values()][0].template.containers[0].env;
    expect(env).toContainEqual({ name: 'DB_HOST', value: 'db.test' });
    expect(env).toContainEqual({ name: 'DB_PASSWORD', valueSource: { secretKeyRef: { secret: 'shop-production-a1b2c3-db-password', version: '1' } } });
    expect(JSON.stringify([...w.services.values()])).not.toContain('pw-one');
    expect([...w.secrets.values()][0].policy.bindings[0].members).toEqual(['serviceAccount:4242-compute@developer.gserviceaccount.com']);
    await w.adapter.compute!.deploy(w.ctx, spec());
    expect(w.versions()).toBe(1);
    await w.adapter.compute!.deploy(w.ctx, spec({ secretEnv: { DB_PASSWORD: 'pw-two' } }));
    expect(w.versions()).toBe(2);
  });
  it('goes back to an earlier version by moving the traffic', async () => {
    const w = await cloud();
    const d = await w.adapter.compute!.deploy(w.ctx, spec());
    await w.adapter.compute!.rollback(w.ctx, d.resource.nativeId, 'shop-00001');
    expect([...w.services.values()][0].traffic).toEqual([{ type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION', revision: 'shop-00001', percent: 100 }]);
    await expect(w.adapter.compute!.destroy(w.ctx, 'projects/other/locations/x/services/y')).rejects.toThrow(/not an app of this account/);
  });
  it('leaves an app alone that it did not make, and tells a failed build plainly', async () => {
    const w = await cloud({ failBuild: true });
    const name = 'v2/projects/my-project-1/locations/asia-southeast1/services/shop-production-a1b2c3';
    w.services.set(name, { name });
    await expect(w.adapter.compute!.deploy(w.ctx, spec())).rejects.toMatchObject({ code: 'RESOURCE_CONFLICT' });
    const { image: _, ...rest } = spec();
    const e: any = await w.adapter.compute!.deploy(w.ctx, { ...rest, source: { digest: 'a'.repeat(64), hasDockerfile: true, pack: async () => Buffer.from('x') } }).catch((x) => x);
    expect(e).toMatchObject({ code: 'DEPLOYMENT_FAILED', message: expect.stringContaining('building the app') });
    expect(JSON.stringify(e.toBody())).not.toContain('log with');
  });
});

describe('the backup work at Google', () => {
  const job = (more = {}) => ({ name: 'shop-production-a1b2c3-backup', region: 'singapore', source: { digest: 'b'.repeat(64), hasDockerfile: true as const, pack: async () => Buffer.from([0x1f, 0x8b]) }, env: {}, secretEnv: { DB_HOST: 'db.test', DB_PASSWORD: 'pw-one', DATABASE_URL: 'mysql://u:pw-one@db.test/x', BACKUP_RECOVERY_KEY: 'open-sesame', BACKUP_KEY: 'b2-key' }, secretsOf: 'shop-production-a1b2c3', sharedSecrets: ['DB_PASSWORD'], schedule: '7 3 * * *', ...more });
  it('runs by the clock of the region, shares the secrets of the app, and shows no password', async () => {
    const w = await cloud(); await w.adapter.compute!.deploy(w.ctx, spec()); const before = w.versions();
    const j = await w.adapter.jobs!.put(w.ctx, job());
    expect(j).toMatchObject({ kind: 'cloud-run-job', nativeId: 'projects/my-project-1/locations/asia-southeast1/jobs/shop-production-a1b2c3-backup' });
    const [made] = [...w.jobs.values()]; const env = made.template.template.containers[0].env;
    expect(env).toContainEqual({ name: 'DB_PASSWORD', valueSource: { secretKeyRef: { secret: 'shop-production-a1b2c3-db-password', version: '1' } } });
    expect(env.map((e: { name: string }) => e.name)).not.toContain('DATABASE_URL');
    expect(JSON.stringify([made, ...w.clocks.values()])).not.toMatch(/pw-one|open-sesame|b2-key/);
    expect(w.versions() - before).toBe(2); expect(made.template.template.maxRetries).toBe(0);
    expect([...w.clocks.values()][0]).toMatchObject({ schedule: '7 3 * * *', timeZone: 'Asia/Singapore', httpTarget: { uri: expect.stringMatching(/^https:\/\/run\.googleapis\.com\/v2\/.*:run$/), oauthToken: { serviceAccountEmail: '4242-compute@developer.gserviceaccount.com' } } });
    await w.adapter.jobs!.put(w.ctx, job({ schedule: '7 */6 * * *' }));
    expect(w.clocks.size).toBe(1); expect([...w.clocks.values()][0].schedule).toBe('7 */6 * * *');
  });
  it('waits for the end, and believes nothing but success', async () => {
    const w = await cloud(); const { nativeId } = await w.adapter.jobs!.put(w.ctx, job());
    await w.adapter.jobs!.run(w.ctx, nativeId, { MODE: 'backup' });
    expect(w.runs[0].overrides.containerOverrides[0].env).toEqual([{ name: 'MODE', value: 'backup' }]);
    await expect(w.adapter.jobs!.run(w.ctx, 'projects/other/locations/x/jobs/y', {})).rejects.toThrow(/not an app of this account/);
    const bad = await cloud({ failJob: true }); const b = await bad.adapter.jobs!.put(bad.ctx, job());
    await expect(bad.adapter.jobs!.run(bad.ctx, b.nativeId, { MODE: 'backup' })).rejects.toMatchObject({ code: 'DEPLOYMENT_FAILED' });
  });
});
