/** What a language needs to be heard at Google. .NET listens only inside its own box without this. */
export const startSettings = (runtime: string | undefined): Record<string, string> => (runtime === 'dotnet' ? { ASPNETCORE_URLS: 'http://0.0.0.0:8080' } : {});

/** Some frameworks look for their database under a name of their own. They get it there, beside the usual DB_HOST and so on. */
export function connectionFor(runtime: string | undefined, framework: string | undefined, s: Readonly<Record<string, string>>): Record<string, string> {
  const kind = s['DB_CONNECTION'];
  if (kind !== 'mysql' && kind !== 'pgsql') return {};
  const [host, port, name, user, password] = [s['DB_HOST'] ?? '', s['DB_PORT'] ?? '', s['DB_DATABASE'] ?? '', s['DB_USERNAME'] ?? '', s['DB_PASSWORD'] ?? ''];
  const login = `${encodeURIComponent(user)}:${encodeURIComponent(password)}`; const ca = s['MYSQL_ATTR_SSL_CA'];
  // Migrations of Rails hold a lock for the whole session, and the shared address of Neon has no sessions.
  const direct = host.replace('-pooler.', '.');
  if (runtime === 'ruby') return { DATABASE_URL: kind === 'mysql' ? `mysql2://${login}@${host}:${port}/${name}${ca ? `?sslca=${encodeURIComponent(ca)}&ssl_mode=verify_identity` : ''}` : `postgresql://${login}@${direct}:${port}/${name}?sslmode=${s['DB_SSLMODE'] ?? 'require'}` };
  if (framework === 'Symfony' && kind === 'mysql') return { DATABASE_URL: `mysql://${login}@${host}:${port}/${name}?charset=utf8mb4` };
  if (runtime === 'java') return { SPRING_DATASOURCE_URL: kind === 'mysql' ? `jdbc:mysql://${host}:${port}/${name}${ca ? '?sslMode=VERIFY_IDENTITY' : ''}` : `jdbc:postgresql://${direct}:${port}/${name}?sslmode=${s['DB_SSLMODE'] ?? 'require'}`, SPRING_DATASOURCE_USERNAME: user, SPRING_DATASOURCE_PASSWORD: password };
  if (runtime === 'dotnet') {
    const q = (v: string) => `"${v.replaceAll('"', '""')}"`;
    return { ConnectionStrings__DefaultConnection: kind === 'mysql' ? `Server=${host};Port=${port};Database=${name};User ID=${q(user)};Password=${q(password)};SslMode=${ca ? 'VerifyFull' : 'Preferred'}` : `Host=${host};Port=${port};Database=${name};Username=${q(user)};Password=${q(password)};SSL Mode=${s['DB_SSLMODE'] === 'disable' ? 'Disable' : 'Require'}` };
  }
  return {};
}
