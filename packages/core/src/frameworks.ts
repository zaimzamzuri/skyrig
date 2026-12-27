/** What people build with, by the name they know it by. Skyrig recognises each of these in the folder and starts it the right way. */
export interface Framework {
  id: string; name: string; language: string;
  runtime: 'static' | 'php' | 'node' | 'python' | 'go' | 'java' | 'ruby' | 'dotnet' | 'docker' | 'workers';
  /** The database that fits best. The person can choose another one. */
  engine?: 'mysql' | 'postgresql' | 'sqlite';
  /** What the folder needs before it can go online, if anything. */
  prepare?: string;
  /** A site with one page that does everything, with a router in the browser. */
  singlePage?: true;
}
const f = (runtime: Framework['runtime'], language: string, engine: Framework['engine'] | undefined, ...all: [id: string, name: string, prepare?: string][]): Framework[] =>
  all.map(([id, name, prepare]) => ({ id, name, language, runtime, ...(engine ? { engine } : {}), ...(prepare ? { prepare } : {}) }));
const built = (command: string, folder: string) => `Build it first with ${command}. Skyrig takes the finished pages from ${folder}.`; const npm = (folder: string) => built('npm run build', folder);
export const FRAMEWORKS: readonly Framework[] = [
  ...f('php', 'PHP', 'mysql', ['laravel', 'Laravel', 'Keep composer.lock in the folder, and set APP_KEY.'], ['symfony', 'Symfony', 'Keep composer.lock in the folder, and set APP_SECRET.'], ['slim', 'Slim'], ['php', 'Plain PHP']),
  ...f('node', 'JavaScript, TypeScript', 'postgresql', ['nextjs', 'Next.js'], ['nuxt', 'Nuxt'], ['sveltekit', 'SvelteKit', 'It needs @sveltejs/adapter-node.'], ['nestjs', 'NestJS'], ['express', 'Express'], ['node', 'Any Node.js app', 'It has to start with npm start and listen on PORT.']),
  ...f('python', 'Python', 'postgresql', ['django', 'Django', 'Add gunicorn to requirements.txt.'], ['fastapi', 'FastAPI', 'The program is main.py or app.py, with an app in it.'], ['flask', 'Flask', 'The program is main.py or app.py, with an app in it.'], ['python', 'Any Python app', 'It needs a main.py, an app.py or a Procfile.']),
  ...f('ruby', 'Ruby', 'postgresql', ['rails', 'Ruby on Rails', 'Set SECRET_KEY_BASE. The file master.key stays on your computer.'], ['sinatra', 'Sinatra', 'It needs a config.ru.']),
  ...f('java', 'Java', 'postgresql', ['spring', 'Spring Boot'], ['java', 'Any Java app', 'Maven or Gradle has to build one program file from it.']),
  ...f('dotnet', 'C#, .NET', 'postgresql', ['aspnet', 'ASP.NET Core', 'Google builds .NET 8 and .NET 10. It does not know .NET 11 yet.']),
  ...f('go', 'Go', 'postgresql', ['go', 'Any Go app', 'It has to listen on PORT.']),
  ...f('docker', 'Any other language', 'postgresql', ['docker', 'Rust, Deno, Bun and others, with a Dockerfile', 'It has to listen on PORT.']),
  ...f('workers', 'JavaScript, TypeScript, all at Cloudflare', 'sqlite', ['hono', 'Hono', 'It needs a wrangler.jsonc.'], ['workers', 'Any app for Cloudflare Workers', 'It needs a wrangler.jsonc.']),
  ...f('static', 'Finished pages', undefined, ['html', 'Plain HTML']),
  ...f('static', 'Built in the browser', undefined, ['react', 'React', npm('dist or build')], ['vue', 'Vue', npm('dist')], ['svelte', 'Svelte', npm('dist')], ['vite', 'Anything with Vite', npm('dist')]).map((x) => ({ ...x, singlePage: true as const })),
  ...f('static', 'Site makers', undefined, ['astro', 'Astro', npm('dist')], ['next-export', 'Next.js, exported', 'Set output to export in next.config, then build it. Skyrig takes the finished pages from out.'], ['gatsby', 'Gatsby', npm('public')], ['hugo', 'Hugo', built('hugo', 'public')], ['jekyll', 'Jekyll', built('jekyll build', '_site')], ['eleventy', 'Eleventy', built('npx @11ty/eleventy', '_site')], ['docusaurus', 'Docusaurus', npm('build')]),
];
