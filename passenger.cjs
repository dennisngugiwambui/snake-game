// Starts the built game under Phusion Passenger (cPanel "Setup Node.js App"). Passenger supplies the port.
const { createServer } = require('node:http');
const next = require('next');

process.chdir(__dirname);
const app = next({ dev: false, dir: __dirname });
const handle = app.getRequestHandler();
app.prepare().then(() => createServer((req, res) => handle(req, res)).listen(process.env.PORT || 3000))
  .catch((e) => { console.error(e); process.exit(1); });
