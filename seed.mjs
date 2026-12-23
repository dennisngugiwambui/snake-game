// Creates one local test admin and one test player with random PINs, saved to test-accounts.txt.
import { randomInt } from 'node:crypto';
import { writeFileSync } from 'node:fs';
process.env.ADMIN_PHONE = '254700000001';
const { register } = await import('./lib/api.mjs');
const { db } = await import('./lib/db.mjs');
const lines = [];
for (const [role, name, phone] of [['Admin', 'Test Admin', '0700000001'], ['Player', 'Test Player', '0700000002']]) {
  db.prepare('DELETE FROM users WHERE phone=?').run('254' + phone.slice(1));
  const pin = String(randomInt(0, 1e6)).padStart(6, '0');
  register({ name, phone, pin, adult: true });
  lines.push(`${role}: number ${phone}  PIN ${pin}`);
}
writeFileSync('test-accounts.txt', lines.join('\n') + '\n');
console.log('Saved test-accounts.txt');
