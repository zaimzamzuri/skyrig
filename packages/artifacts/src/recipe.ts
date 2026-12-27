/**
 * How to start an app at the builder of Google. It starts Go, Java, .NET and most Node.js apps by itself, but it serves the top folder
 * of a PHP app instead of public/, and it has to be told how Rails, Django and some others start. Skyrig adds that to the upload.
 * An app that brings a Dockerfile or a Procfile knows better, and gets nothing.
 */
export interface Recipe {
  /** The framework, when it was recognised: "Laravel". */
  framework: string | null;
  /** Files that Skyrig puts into the upload. Nothing is written into the folder of the app. */
  files: Record<string, string>;
  /** What a person should know before saying yes. */
  notes: string[];
  /** Settings that the app cannot start without. */
  needs: string[];
}
type Read = (path: string) => string | undefined;

const PORT = '${PORT:-8080}';
/** Laravel and Symfony send all addresses that are no file to one program. Files that start with a dot are never shown. */
const nginx = (root: string) => `worker_processes 1;
pid /tmp/nginx.pid;
error_log stderr warn;
events { worker_connections 512; }
http {
  include /layers/google.utils.nginx/nginx/conf/mime.types;
  default_type application/octet-stream;
  access_log off;
  sendfile on;
  gzip on;
  gzip_types text/css application/javascript application/json image/svg+xml;
  client_max_body_size 32m;
  client_body_temp_path /tmp/nginx-body;
  fastcgi_temp_path /tmp/nginx-fastcgi;
  proxy_temp_path /tmp/nginx-proxy;
  uwsgi_temp_path /tmp/nginx-uwsgi;
  scgi_temp_path /tmp/nginx-scgi;
  map $http_x_forwarded_proto $secure { default ""; https on; }
  server {
    listen __PORT__ default_server;
    root ${root};
    index index.php index.html;
    location ~ /\\. { return 404; }
${root === '/workspace' ? '    location ~ ^/(vendor/|node_modules/|composer\\.(json|lock)$|Procfile$|skyrig-|.*\\.(sql|sqlite|md|yml|yaml|ini|log)$) { return 404; }\n' : ''}    location / { try_files $uri $uri/ /index.php$is_args$args; }
    location ~ \\.php$ {
      try_files $uri =404;
      fastcgi_pass unix:/layers/google.php.webconfig/webconfig/app.sock;
      fastcgi_read_timeout 300s;
      include /workspace/skyrig-fastcgi.conf;
      fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
      fastcgi_param HTTPS $secure if_not_empty;
    }
  }
}
`;
const FASTCGI = ['QUERY_STRING $query_string', 'REQUEST_METHOD $request_method', 'CONTENT_TYPE $content_type', 'CONTENT_LENGTH $content_length', 'SCRIPT_NAME $fastcgi_script_name', 'REQUEST_URI $request_uri', 'DOCUMENT_URI $document_uri',
  'DOCUMENT_ROOT $document_root', 'SERVER_PROTOCOL $server_protocol', 'REQUEST_SCHEME $scheme', 'GATEWAY_INTERFACE CGI/1.1', 'REMOTE_ADDR $remote_addr', 'REMOTE_PORT $remote_port', 'SERVER_ADDR $server_addr', 'SERVER_PORT $server_port', 'SERVER_NAME $server_name']
  .map((x) => `fastcgi_param ${x};\n`).join('');
/** If one of the two ends, the server ends too, and the cloud starts a new one. */
const PHP_START = `sed "s/__PORT__/${PORT}/" /workspace/skyrig-nginx.conf > /tmp/nginx.conf
php-fpm -R --nodaemonize --fpm-config /layers/google.php.webconfig/webconfig/php-fpm.conf &
nginx -c /tmp/nginx.conf -g 'daemon off;' &
wait -n
exit 1`;
const script = (...lines: string[]) => ({ Procfile: 'web: bash skyrig-start.sh\n', 'skyrig-start.sh': `#!/bin/bash\n# Added by Skyrig to the upload, not to your folder. A Procfile or a Dockerfile of your own takes its place.\nset -e\n${lines.join('\n')}\n` });
/** Symfony does not start without this file, and the own one stays at home because it can hold passwords. Settings of the app win over these. */
const SYMFONY_ENV = '# Added by Skyrig to the upload. It holds no secrets.\nAPP_ENV=prod\nAPP_SECRET=\nAPP_SHARE_DIR=var/share\nDEFAULT_URI=http://localhost\nMAILER_DSN=null://null\nMESSENGER_TRANSPORT_DSN=sync://\nDATABASE_URL="postgresql://app@127.0.0.1:5432/app?serverVersion=17&charset=utf8"\n';
/** The building stops when a setting of the app is not known. So its names go along, but never what is in them. */
const symfonyEnv = (names: readonly string[]) => SYMFONY_ENV + names.filter((n) => !SYMFONY_ENV.includes(`\n${n}=`)).map((n) => `${n}=\n`).join('');
const DB = '[ -n "${DATABASE_URL:-}${DB_HOST:-}" ]';
const tables = (what: string) => `Tables: ${what} brings its tables up to date each time it starts.`;

const SOLID = 'Rails: Solid Cache, Queue and Cable want databases of their own. Let them share the main one in config/database.yml, or take them out.';
/** The Ruby builder of Google brings a Bundler from 2022, which cannot read the lock file of a new app. The official image of Ruby can. */
const ruby = (gems: string, read: Read, ...start: string[]): Record<string, string> => {
  const version = /\d+\.\d+(?:\.\d+)?/.exec(read('.ruby-version') ?? /^\s*ruby\s+["'][^"']*["']/m.exec(gems)?.[0] ?? /RUBY VERSION\s+ruby [\d.]+/.exec(read('Gemfile.lock') ?? '')?.[0] ?? '')?.[0] ?? '3.4';
  const { 'skyrig-start.sh': run } = script(...start);
  return { 'skyrig-start.sh': run, Dockerfile: `# Added by Skyrig to the upload, not to your folder. A Dockerfile of your own takes its place.
FROM ruby:${version}-slim
RUN apt-get update -qq && apt-get install -y --no-install-recommends build-essential git pkg-config libpq-dev default-libmysqlclient-dev libsqlite3-dev libyaml-dev && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace
ENV RACK_ENV=production RAILS_ENV=production RAILS_LOG_TO_STDOUT=1 RAILS_SERVE_STATIC_FILES=1 BUNDLE_WITHOUT=development:test
COPY . .
RUN if [ -f Gemfile.lock ]; then bundle lock --add-platform x86_64-linux; fi && bundle install
RUN if grep -qE '^ +(propshaft|sprockets-rails) ' Gemfile.lock; then SECRET_KEY_BASE_DUMMY=1 bundle exec ruby bin/rails assets:precompile; fi
CMD ["bash", "skyrig-start.sh"]
` };
};

export function recipe(runtime: string, names: ReadonlySet<string>, read: Read, settings: readonly string[] = []): Recipe {
  const out: Recipe = { framework: null, files: {}, notes: [], needs: [] };
  if (names.has('Dockerfile')) return names.has('bin/rails') ? { framework: 'Rails', files: {}, notes: /solid_(cache|queue|cable)/.test(read('Gemfile') ?? '') ? [SOLID] : [], needs: ['SECRET_KEY_BASE'] } : out;
  const own = names.has('Procfile');
  const as = (framework: string | null, files: Record<string, string> = {}, notes: string[] = [], needs: string[] = []): Recipe => ({ framework, files: own ? {} : files, notes: own ? [] : notes, needs });
  const json = (path: string): Record<string, Record<string, string> | undefined> => { try { return JSON.parse(read(path) ?? '{}') as Record<string, Record<string, string>>; } catch { return {}; } };

  if (runtime === 'php') {
    const req = json('composer.json')['require'] ?? {};
    const web = names.has('public/index.php');
    const php = (...before: string[]) => ({ ...script(...before, PHP_START), 'skyrig-nginx.conf': nginx(web ? '/workspace/public' : '/workspace'), 'skyrig-fastcgi.conf': FASTCGI });
    if (req['laravel/framework']) return as('Laravel', php('export LOG_CHANNEL="${LOG_CHANNEL:-stderr}"', `if ${DB}; then php artisan migrate --force; fi`), [tables('Laravel')], ['APP_KEY']);
    if (req['symfony/framework-bundle']) return as('Symfony', { ...(names.has('.env') ? {} : { '.env': symfonyEnv(settings) }), ...php('export APP_ENV=prod', `if ${DB} && [ -d vendor/doctrine/doctrine-migrations-bundle ]; then php bin/console doctrine:migrations:migrate --no-interaction --allow-no-migration; fi`) }, [tables('Symfony')], ['APP_SECRET', ...settings.filter((n) => !SYMFONY_ENV.includes(`\n${n}=`))]);
    return as(req['slim/slim'] ? 'Slim' : null, php());
  }
  if (runtime === 'node') {
    const p = json('package.json'); const has = (n: string) => Boolean(p['dependencies']?.[n] ?? p['devDependencies']?.[n]);
    const start = (cmd: string) => script(`export PORT="${PORT}" HOST=0.0.0.0`, `exec ${cmd}`);
    if (has('next')) return as('Next.js');
    if (has('nuxt')) return as('Nuxt', start('node .output/server/index.mjs'));
    if (has('@sveltejs/kit')) return as('SvelteKit', start('node build'), has('@sveltejs/adapter-node') ? [] : ['SvelteKit: this app has no adapter for a server of its own, so it will not start. Add @sveltejs/adapter-node, and use it in the settings of SvelteKit.']);
    if (has('@nestjs/core')) return as('NestJS', start('node dist/main'));
    if (has('astro')) return as('Astro', start('node dist/server/entry.mjs'), has('@astrojs/node') ? [] : ['Astro: without @astrojs/node this is a static site. Choose level 1 for it.']);
    if (has('react-router') && has('@react-router/serve')) return as('React Router');
    return as(has('fastify') ? 'Fastify' : has('express') ? 'Express' : has('hono') ? 'Hono' : null, {}, p['scripts']?.['start'] || names.has('server.js') || names.has('index.js') ? [] : ['Node.js: Google starts the app with npm start, and package.json has no such command.']);
  }
  if (runtime === 'python') {
    const listed = `${read('requirements.txt') ?? ''}\n${read('pyproject.toml') ?? ''}`.toLowerCase();
    if (names.has('manage.py')) {
      const main = /DJANGO_SETTINGS_MODULE["'],\s*["']([\w.]+)\.settings[\w.]*["']/.exec(read('manage.py') ?? '')?.[1];
      if (main) return as('Django', script(`if ${DB}; then python manage.py migrate --noinput; fi`, `exec gunicorn --bind "0.0.0.0:${PORT}" --workers 1 --threads 8 ${main}.wsgi`), [tables('Django'),
        ...(listed.includes('gunicorn') ? [] : ['Django: add gunicorn to requirements.txt. It is the program that answers the visitors.'])]);
    }
    return as(/\bfastapi\b/.test(listed) ? 'FastAPI' : /\bflask\b/.test(listed) ? 'Flask' : /\bstreamlit\b/.test(listed) ? 'Streamlit' : null);
  }
  if (runtime === 'ruby') {
    const gems = read('Gemfile') ?? ''; const rack = names.has('config.ru');
    if (names.has('bin/rails')) return as('Rails', ruby(gems, read, `if ${DB}; then bundle exec ruby bin/rails db:prepare; fi`, `exec bundle exec ruby bin/rails server -b 0.0.0.0 -p "${PORT}"`),
      [tables('Rails'), ...(/solid_(cache|queue|cable)/.test(gems) ? [SOLID] : [])], ['SECRET_KEY_BASE']);
    if (rack) return as(/['"]sinatra['"]/.test(gems) ? 'Sinatra' : null, ruby(gems, read, /['"]puma['"]/.test(gems) ? `exec bundle exec puma -b "tcp://0.0.0.0:${PORT}"` : `exec bundle exec rackup -o 0.0.0.0 -p "${PORT}"`));
    return as(null, {}, own ? [] : ['Ruby: Skyrig cannot guess how this app starts. Add a config.ru, or a file Procfile with a line like: web: ruby app.rb']);
  }
  if (runtime === 'java') return as(/spring-boot/.test(`${read('pom.xml') ?? ''}${read('build.gradle') ?? ''}${read('build.gradle.kts') ?? ''}`) ? 'Spring Boot' : null);
  if (runtime === 'dotnet') return as([...names].some((n) => /^[^/]+\.(cs|fs|vb)proj$/.test(n) && (read(n) ?? '').includes('Microsoft.NET.Sdk.Web')) ? 'ASP.NET Core' : null);
  if (runtime === 'go') { const mod = read('go.mod') ?? ''; return as(/gin-gonic\/gin/.test(mod) ? 'Gin' : /labstack\/echo/.test(mod) ? 'Echo' : /gofiber\/fiber/.test(mod) ? 'Fiber' : null); }
  return out;
}
