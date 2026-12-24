// Gives an existing account access to the admin dashboard and prints its new password, once.
// Run on the server: node admin.mjs 07XXXXXXXX    (also use it to reset a forgotten password)
import { grantAdmin } from './lib/api.mjs';
import { client, ready } from './lib/db.mjs';
const phone = process.argv[2];
if (!phone) { console.error('Usage: node admin.mjs <M-Pesa number>'); process.exit(1); }
try { await ready(); console.log(`Admin password for ${phone}: ${await grantAdmin(phone)}`); } catch (e) { console.error(e.message); process.exitCode = 1; }
await client.close();
