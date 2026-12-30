// Creates one local test admin and one test player with random secrets, saved to test-accounts.txt.
import { randomInt } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const { register, grantAdmin } = await import('./lib/api.mjs');
const { pool, q, ready } = await import('./lib/db.mjs');
await ready();
const lines = [];
for (const [role, name, phone] of [['Admin', 'Test Admin', '0700000001'], ['Player', 'Test Player', '0700000002']]) {
  await q('DELETE FROM users WHERE phone = ?', ['254' + phone.slice(1)]);
  const pin = String(randomInt(0, 1e6)).padStart(6, '0');
  await register({ name, phone, pin, adult: true, terms: true });
  if (role === 'Player') lines.push(`${role}: number ${phone}  PIN ${pin}`);
}
lines.push(`Admin: sign in on the same page with number 0700000001 and password ${await grantAdmin('0700000001')}`);
writeFileSync('test-accounts.txt', lines.join('\n') + '\n', { mode: 0o600 });
console.log('Saved test-accounts.txt');
await pool.end();
