// Writes random MySQL passwords and connection strings into .env.local, once. Existing values are kept.
import { randomBytes } from 'node:crypto';
import { appendFileSync, chmodSync, existsSync, readFileSync } from 'node:fs';

const file = '.env.local', text = existsSync(file) ? readFileSync(file, 'utf8') : '';
if (/^DATABASE_URL=/m.test(text)) console.log('DATABASE_URL is already set in .env.local. Nothing changed.');
else {
  const root = randomBytes(24).toString('hex'), app = randomBytes(24).toString('hex');
  appendFileSync(file, `
# MySQL (written by npm run db:env). Keep this file private.
MYSQL_ROOT_PASSWORD=${root}
MYSQL_PASSWORD=${app}
DATABASE_ADMIN_URL=mysql://root:${root}@127.0.0.1:3309/snakestake
DATABASE_URL=mysql://snakestake:${app}@127.0.0.1:3309/snakestake
`, { mode: 0o600 });
  chmodSync(file, 0o600);
  console.log('Added the MySQL settings to .env.local');
}
