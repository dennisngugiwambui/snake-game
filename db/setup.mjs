// The database script. Run: npm run db:setup
// With MONGODB_ADMIN_URI (the local Docker database) it also starts the replica set and creates the app's own user.
// With only MONGODB_URI (MongoDB Atlas, or a server managed by someone else) it creates the collections and indexes.
import { MongoClient } from 'mongodb';
import { applySchema } from '../lib/schema.mjs';

try { process.loadEnvFile('.env.local'); } catch { /* variables may come from the environment */ }
const { MONGODB_URI: uri, MONGODB_ADMIN_URI: adminUri } = process.env;
if (!uri) { console.error('Set MONGODB_URI in .env.local (npm run db:env writes a local one).'); process.exit(1); }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function connect(url) {
  for (let i = 0; ; i++) {
    const client = new MongoClient(url, { serverSelectionTimeoutMS: 2000 });
    try { await client.db('admin').command({ ping: 1 }); return client; } catch (e) {
      await client.close();
      if (i >= 30) throw e;
      await sleep(2000); // a new container takes a little while to start
    }
  }
}

if (adminUri) {
  const root = await connect(adminUri), admin = root.db('admin');
  try { await admin.command({ replSetGetStatus: 1 }); } catch (e) {
    if (e.codeName !== 'NotYetInitialized') throw e;
    await admin.command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27017' }] } });
    console.log('Replica set started');
  }
  while (!(await admin.command({ hello: 1 })).isWritablePrimary) await sleep(500);
  const app = new URL(uri), name = app.pathname.slice(1) || 'snakestake';
  const user = decodeURIComponent(app.username), pwd = decodeURIComponent(app.password);
  // Never rewrite the administrator: that would take its rights away.
  if (user && user !== decodeURIComponent(new URL(adminUri).username)) {
    const exists = (await admin.command({ usersInfo: user })).users.length > 0;
    await admin.command({ [exists ? 'updateUser' : 'createUser']: user, pwd, roles: [{ role: 'readWrite', db: name }] });
    console.log(`App user "${user}" can read and write "${name}" only`);
  }
  await applySchema(root.db(name));
  await root.close();
} else {
  const client = await connect(uri);
  await applySchema(client.db());
  await client.close();
}
console.log('Database ready: collections, rules, indexes and default settings are in place.');
