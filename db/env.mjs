// Writes random MongoDB passwords and connection strings into .env.local, once. Existing values are kept.
import { randomBytes } from 'node:crypto';
import { appendFileSync, chmodSync, existsSync, readFileSync } from 'node:fs';

const file = '.env.local', text = existsSync(file) ? readFileSync(file, 'utf8') : '';
const has = (key) => new RegExp(`^${key}=`, 'm').test(text);
if (has('MONGODB_URI')) console.log('MONGODB_URI is already set in .env.local. Nothing changed.');
else {
  const root = randomBytes(24).toString('hex'), app = randomBytes(24).toString('hex');
  appendFileSync(file, `
# MongoDB (written by npm run db:env). Keep this file private.
MONGO_ROOT_USER=root
MONGO_ROOT_PASSWORD=${root}
MONGODB_ADMIN_URI=mongodb://root:${root}@127.0.0.1:27017/?authSource=admin&directConnection=true
MONGODB_URI=mongodb://snakestake:${app}@127.0.0.1:27017/snakestake?authSource=admin&directConnection=true
`, { mode: 0o600 });
  chmodSync(file, 0o600);
  console.log('Added the MongoDB settings to .env.local');
}
