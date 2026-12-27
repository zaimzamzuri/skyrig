import { z } from 'zod';
import { BackupRhythm, CostMode, DatabaseEngine, SQLITE_RUNTIMES, SkyrigError } from '@skyrig/contracts';

/** What the wizard asks. Every level uses some of the answers and leaves the rest alone. */
export const Answers = z.strictObject({
  name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/, 'use small letters, digits and hyphens').default('my-stack'),
  runtime: z.enum(['php', 'node', 'python', 'go', 'java', 'ruby', 'dotnet', 'docker', 'workers']).default('php'),
  singlePage: z.boolean().default(false),
  engine: DatabaseEngine.default('mysql'),
  files: z.boolean().default(false),
  region: z.enum(['singapore', 'tokyo', 'us-east', 'us-west', 'europe']).default('singapore'),
  costMode: CostMode.exclude(['performance-first']).default('free-tier-optimized'),
  every: BackupRhythm.default('day'),
  keepDays: z.int().min(7).max(365).default(30),
  mode: z.enum(['spread', 'failover']).default('spread'),
  copies: z.int().min(1).max(10).default(1),
});
export type Answers = z.infer<typeof Answers>;
export type Question = Exclude<keyof Answers, 'name'>;
export interface Level {
  id: 1 | 2 | 3 | 4 | 5; title: string; grade: string; about: string;
  /** The names that people look for, shown before anything is chosen. */
  names: readonly string[];
  /** What is new against the level below. */
  adds: readonly string[];
  /** What a person should know before choosing it. */
  mind: readonly string[];
  asks: readonly Question[];
  /** The same level for an app in JavaScript that lives at Cloudflare alone: fewer questions, and what is different. */
  workers?: { asks: readonly Question[]; note: string };
}

export const LEVELS: readonly Level[] = [
  { id: 1, title: 'A static site', grade: 'Easy', about: 'Finished pages: a landing page, a portfolio, documents, or a built React or Vue app.',
    names: ['HTML', 'React', 'Vue', 'Svelte', 'Astro', 'Hugo'],
    adds: ['Online at Cloudflare, close to every visitor', 'Visits are free and not counted', 'Going back to an earlier version'],
    mind: ['One account, and no payment method', 'It runs no PHP and has no database'], asks: ['singlePage'] },
  { id: 2, title: 'An app', grade: 'Easy', about: 'A program that answers visitors, in JavaScript, TypeScript, PHP, Python, Ruby, Java, C#, Go or any other language in a container.',
    names: ['Next.js', 'Laravel', 'Django', 'Rails', 'Spring Boot', '.NET', 'Go', 'Docker'],
    adds: ['A server that sleeps when nobody comes', 'Settings and passwords in a secret store', 'The latest lines of the app'],
    mind: ['Google needs a billing account, even for the free amount. JavaScript and TypeScript, all at Cloudflare, need none', 'What the app writes to its own disk is gone after a restart'], asks: ['runtime', 'region'],
    workers: { asks: ['runtime'], note: 'One account, no payment method, and close to every visitor. The free plan answers 100,000 requests a day. Above that visitors see an error until midnight UTC.' } },
  { id: 3, title: 'An app with a database', grade: 'Medium', about: 'Shops, SaaS and everything that remembers its users.',
    names: ['MySQL', 'PostgreSQL', 'SQLite', 'File storage'],
    adds: ['MySQL, PostgreSQL or SQLite', 'A place for uploaded files, if you want it', 'The app finds both by itself'],
    mind: ['The databases stop at their free limit and need no card', 'The place for files needs a payment method'], asks: ['runtime', 'engine', 'files', 'region'],
    workers: { asks: ['runtime', 'files', 'region'], note: 'The database is D1, which is SQLite at Cloudflare. It needs no payment method, stops at its free amount, and can go back to any minute of the last 7 days.' } },
  { id: 4, title: 'With offsite backup', grade: 'Advanced', about: 'For data that must not get lost, whatever happens to one company or one account.',
    names: ['Encrypted copies', 'Backblaze B2'],
    adds: ['Encrypted copies at another company, by the clock, also when your computer is off', 'One before every new version', 'Each copy is read back and compared', 'Putting one back, after your yes'],
    mind: ['You keep a recovery key. Without it nobody can open the copies'], asks: ['runtime', 'engine', 'files', 'region', 'every', 'keepDays'],
    workers: { asks: ['runtime', 'files', 'region'], note: 'With Cloudflare alone there is no copy at another company. What you get is level 3: the database can go back to any minute of the last 7 days. For copies elsewhere, choose another language.' } },
  { id: 5, title: 'A complete system', grade: 'Expert', about: 'The app runs twice, in two regions, behind one address.',
    names: ['Load balancer', 'Two regions'],
    adds: ['A second copy in another region', 'A balancer that shares the visitors and goes around a copy that is down', 'More servers at busy times, as many as you allow'],
    mind: ['The app has to keep sessions in the database or in cookies', 'The free balancer passes 100,000 requests a day, and one visit can take several', 'The database stays one: if it is down, both copies wait for it'], asks: ['runtime', 'engine', 'files', 'region', 'mode', 'copies', 'every', 'keepDays'],
    workers: { asks: ['runtime', 'files', 'region'], note: 'Cloudflare runs the app close to every visitor by itself, so there is no second copy and no balancer to set up. The database stays one, it can go back to any minute of the last 7 days, and there is no copy at another company.' } },
];

/** The databases, and what each one gives for free. */
export const DATABASES = [
  { id: 'mysql', name: 'MySQL', at: 'TiDB Cloud', free: '5 GiB free, no card' },
  { id: 'postgresql', name: 'PostgreSQL', at: 'Neon', free: '1 GB free, no card' },
  { id: 'sqlite', name: 'SQLite', at: 'Turso', free: '5 GB free, no card' },
] as const;
/** Why a database cannot be chosen here, in words for the person who looks for it. Nothing means: it can. */
export function whyNot(level: number, runtime: string, engine: string): string | undefined {
  if (runtime === 'workers') return engine === 'sqlite' ? undefined : 'Not when all is at Cloudflare. Choose Next.js, Express or another one at Google to use it.';
  if (engine !== 'sqlite') return undefined;
  if (!SQLITE_RUNTIMES.includes(runtime)) return 'SQLite works with JavaScript, TypeScript, Python, Go or a container here. Choose MySQL or PostgreSQL for this language.';
  return level > 3 ? 'Skyrig cannot make offsite backups of SQLite yet. Choose MySQL or PostgreSQL, or stay at level 3.' : undefined;
}

/** The stack of a level. Only the parts of that level are in it, so nothing comes as a surprise. */
export function levelStack(level: number, input: unknown): Record<string, unknown> {
  const l = LEVELS.find((x) => x.id === level);
  if (!l) throw new SkyrigError('VALIDATION_FAILED', `There is no level ${level}. Choose one from 1 to 5.`);
  const r = Answers.safeParse(input);
  if (!r.success) throw new SkyrigError('VALIDATION_FAILED', 'An answer does not fit.', { details: { issues: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) } });
  const a = r.data;
  const metadata = { name: a.name, version: 1, description: `Level ${l.id}: ${l.title}` };
  if (level === 1) return { apiVersion: 'skyrig/v1', kind: 'StackBlueprint', metadata, spec: { policies: { costMode: 'strict-zero' }, region: {}, compute: { runtime: 'static', preferredProviders: ['cloudflare'], ...(a.singlePage ? { singlePage: true } : {}) } } };
  if (a.runtime === 'workers') return { apiVersion: 'skyrig/v1', kind: 'StackBlueprint', metadata: { ...metadata, description: level === 2 ? 'An app at Cloudflare alone' : 'An app with a database at Cloudflare alone' }, spec: {
    policies: { costMode: a.costMode }, region: { preferred: a.region }, compute: { runtime: 'workers', preferredProviders: ['cloudflare'] },
    ...(level >= 3 ? { database: { engine: 'sqlite', preferredProviders: ['cloudflare'] } } : {}), ...(level >= 3 && a.files ? { storage: { preferredProviders: ['cloudflare'] } } : {}),
  } };
  const no = level >= 3 ? whyNot(level, a.runtime, a.engine) : undefined; if (no) throw new SkyrigError('VALIDATION_FAILED', no);
  return { apiVersion: 'skyrig/v1', kind: 'StackBlueprint', metadata, spec: {
    policies: { costMode: a.costMode }, region: { preferred: a.region },
    compute: { runtime: a.runtime, preferredProviders: ['google-cloud-run'], maxInstances: level === 5 ? a.copies : 1 },
    ...(level >= 3 ? { database: { engine: a.engine, preferredProviders: [{ mysql: 'tidb-cloud', postgresql: 'neon', sqlite: 'turso' }[a.engine]] } } : {}),
    ...(level >= 3 && a.files ? { storage: { preferredProviders: ['cloudflare'] } } : {}),
    ...(level >= 4 ? { backup: { preferredProviders: ['backblaze-b2'], every: a.every, keepDays: a.keepDays } } : {}),
    ...(level === 5 ? { balancer: { preferredProviders: ['cloudflare'], mode: a.mode } } : {}),
  } };
}
/** Which level a saved stack stands for. Stacks that people wrote themselves count too. */
export function levelOf(spec: { compute: { runtime: string }; database?: unknown; storage?: unknown; backup?: unknown; balancer?: unknown }): Level['id'] {
  return spec.compute.runtime === 'static' ? 1 : spec.balancer ? 5 : spec.backup ? 4 : spec.database || spec.storage ? 3 : 2;
}
