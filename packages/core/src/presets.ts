/** Only stacks that Skyrig can really build today. */
const stack = (name: string, spec: string) => `apiVersion: skyrig/v1\nkind: StackBlueprint\nmetadata:\n  name: ${name}\n  version: 1\nspec:\n  policies:\n    costMode: free-tier-optimized\n  region:\n    preferred: singapore\n${spec}`;
const compute = (runtime: string) => `  compute:\n    runtime: ${runtime}\n    preferredProviders: [google-cloud-run]\n    memoryMiB: 512\n    maxInstances: 1\n`;
const mysql = '  database:\n    engine: mysql\n    preferredProviders: [tidb-cloud]\n';
const postgres = '  database:\n    engine: postgresql\n    preferredProviders: [neon]\n';
const sqlite = '  database:\n    engine: sqlite\n    preferredProviders: [turso]\n';
const files = '  storage:\n    preferredProviders: [cloudflare]\n';
const backup = '  backup:\n    preferredProviders: [backblaze-b2]\n    every: day\n    keepDays: 30\n';
export const PRESETS: readonly { id: string; title: string; about: string; manifest: string }[] = [
  { id: 'static-site', title: 'A static site', about: 'Finished pages at Cloudflare, free and without a payment method.', manifest: stack('static-site', '  compute:\n    runtime: static\n    preferredProviders: [cloudflare]\n').replace('free-tier-optimized', 'strict-zero') },
  { id: 'cloudflare-only', title: 'JavaScript at Cloudflare alone', about: 'An app and its database in one account, free and without a payment method.', manifest: stack('cloudflare-only', '  compute:\n    runtime: workers\n    preferredProviders: [cloudflare]\n  database:\n    engine: sqlite\n    preferredProviders: [cloudflare]\n').replace('free-tier-optimized', 'strict-zero') },
  { id: 'php-mysql', title: 'PHP with MySQL and files', about: 'For LaunchX, Venturi and Laravel: Cloud Run, TiDB Cloud and Cloudflare R2.', manifest: stack('php-mysql', compute('php') + mysql + files) },
  { id: 'php-postgres', title: 'PHP with PostgreSQL', about: 'Cloud Run and Neon.', manifest: stack('php-postgres', compute('php') + postgres) },
  { id: 'node-postgres', title: 'Node.js with PostgreSQL', about: 'Cloud Run and Neon.', manifest: stack('node-postgres', compute('node') + postgres) },
  { id: 'python-postgres', title: 'Python with PostgreSQL', about: 'Cloud Run and Neon.', manifest: stack('python-postgres', compute('python') + postgres) },
  { id: 'node-sqlite', title: 'Node.js with SQLite', about: 'Cloud Run and Turso.', manifest: stack('node-sqlite', compute('node') + sqlite) },
  { id: 'rails-postgres', title: 'Ruby on Rails with PostgreSQL', about: 'Cloud Run and Neon. For Sinatra too.', manifest: stack('rails-postgres', compute('ruby') + postgres) },
  { id: 'java-postgres', title: 'Spring Boot with PostgreSQL', about: 'Cloud Run and Neon.', manifest: stack('java-postgres', compute('java') + postgres) },
  { id: 'dotnet-postgres', title: 'ASP.NET Core with PostgreSQL', about: 'Cloud Run and Neon.', manifest: stack('dotnet-postgres', compute('dotnet') + postgres) },
  { id: 'docker', title: 'Any container', about: 'Your Dockerfile or a ready image on Cloud Run.', manifest: stack('any-container', compute('docker')) },
  { id: 'complete-php', title: 'A complete system', about: 'PHP in two regions behind a balancer, with MySQL, files and encrypted backups at Backblaze.', manifest: stack('complete-php', compute('php') + mysql + files + backup + '  balancer:\n    preferredProviders: [cloudflare]\n    mode: spread\n') },
];
