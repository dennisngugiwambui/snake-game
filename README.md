# Snake Stake
Snake game with stakes, wallet and admin screen (Next.js, MongoDB). M-Pesa (Daraja paybill or till, or KCB Buni) is set up in the admin dashboard; until a live method is on, players cannot deposit. Sandbox methods work for admins only.

## Set up on a new computer

### 1. What you need
| Tool | Version | Check with |
|---|---|---|
| Node.js | 22 or newer | `node -v` |
| Docker, with Compose | any recent | `docker compose version` |
| Git | any | `git --version` |

Docker must be running. On Linux, if `docker ps` says permission denied, run `sudo usermod -aG docker $USER`, then sign out and in again. No Docker? Use MongoDB Atlas instead, see [Database](#database).

### 2. Get the code and install
    git clone https://github.com/dennisngugiwambui/snake-game.git
    cd snake-game
    npm install

### 3. Create the database
    npm run db:env      # writes random database passwords to .env.local (once)
    npm run db:up       # starts MongoDB in Docker; the first run downloads about 1.2 GB
    npm run db:setup    # the database script: collections, rules, indexes, default settings

Success ends with `Database ready`. Port 27017 must be free.

### 4. Start the game
    npm run build
    npm start

Open **http://localhost:3000**. While changing code, use `npm run dev` instead of the two commands above.

### 5. Create the owner account
1. In the game, choose **Create account** and register your M-Pesa number with a 6-digit PIN.
2. In a second terminal, in the project folder, run `node admin.mjs 07XXXXXXXX` (your number). It prints the dashboard password once.
3. Sign in at **http://localhost:3000/admin**.

For a quick look instead, `node seed.mjs` creates a test owner and a test player and saves their sign-ins to `test-accounts.txt`. Never run it on a live system.

### 6. Set up the business (in the dashboard)
1. **Stakes and odds:** level, minimum and maximum stake, withdrawal limits and fee.
2. **Demo access:** demo amount and number of days.
3. **Payment methods:** add your M-Pesa paybill, till or KCB Buni keys. M-Pesa has to call your server back, so this needs a public `https://` address; it cannot confirm payments to `localhost`. Until a live method is on, players cannot deposit. Sandbox methods work for the owner only.

### Every day after that
    npm start                      # the database starts by itself with Docker
    npm run db:up                  # only if the database is stopped
    docker compose --env-file .env.local stop   # stop the database, keeping the data

After pulling an update: `npm install && npm run db:setup && npm run build`, then restart.

### If something goes wrong
| What you see | What to do |
|---|---|
| `The database is not set up` in the server output | `npm run db:setup` |
| `ECONNREFUSED ...27017` | Start Docker, then `npm run db:up` |
| `Authentication failed` | `.env.local` does not match the existing database. Restore the old `.env.local`, or delete the data and start over with `docker compose --env-file .env.local down -v` (**erases everything**) |
| `port is already allocated` | Another MongoDB is using 27017. Stop it first |
| Sign-in does not stick when opened from a phone | A production build needs `https://` on any address other than localhost |
| `No connection` in the game | The server is not running or the network dropped. The apple is counted once it returns |

## Demo and free stakes
- **New players:** the owner sets the demo amount and how many days it lasts under **Demo access**.
- **Switch it off:** turning the demo off removes it from every player and gives none to new ones.
- **Particular players:** select them under **Players**, then give demo money or a free stake. This works even for people who already use real money.
- **Real money:** the first deposit, owner top-up or real round closes a player's demo.
- **Free stake:** a number of rounds at a set stake, until a date. The player pays nothing. Winnings above the stake go to the real balance and can be withdrawn; a lost round costs them nothing.

`npm test` checks the game, money and admin rules in a throwaway database. `node seed.mjs` makes local test accounts (never run on a live database).
Taking real stakes requires a gambling licence.

## Game rules
1. Set the stake, then press Play. The stake is locked until the round ends, and only one round runs at a time.
2. The snake moves on its own; steer with the on-board arrows, a swipe or the keyboard (arrows or WASD). Walls wrap around.
3. Each apple raises the multiplier. A set share of rounds (10% by default, changeable in the dashboard) is poisoned on the very first apple; a safe first apple pays more to make up for it. Cash out after any apple.
4. A poisoned apple ends the round and loses the stake. Which apple is poisoned is sealed before the round starts.
5. Biting yourself ends the round and loses the stake. Any part of the body counts, including the tip of the tail.
6. Every round must be finished. Refreshing the page carries it on from the same spot. Signing out, being signed out by the owner, or staying away for 2 minutes loses the stake, apples eaten included.

The published average return assumes no bites; each bite lowers what a player gets back. Bites are detected in the player's browser.

## Levels, withdrawals and fees
The owner sets these under **Stakes and odds**.
- **Level:** Easy, Medium or Hard changes how often the poison strikes early, how fast the multiplier climbs and how much is paid back. The odds can also be tuned by hand. The level and odds are shown to the owner only.
- **Withdrawals:** minimum and maximum per request, and a percentage fee taken from each one. The fee is fixed when the request is made and is returned if the request is rejected.

## Admin access and security
- Create your account in the game, then run `node admin.mjs <your number>` on the server. It prints a password once. Run it again to reset a lost password.
- Sign in at `/admin`. A game sign-in never opens the dashboard, and nothing on the website can create an owner.
- Dashboard sessions end after 8 hours, or 30 minutes without activity. Five wrong passwords lock sign-in for 15 minutes.
- Every admin action is recorded under **Activity log**.
- In production, serve the site over https only, keep `.env.local` readable by the app alone and back up the database.

## Database
- `db/setup.mjs` is safe to run again after an update; it never removes data.
- **MongoDB Atlas or another server:** put its connection string in `MONGODB_URI` (no `MONGODB_ADMIN_URI`), then run `npm run db:setup`. The server must be a replica set, as Atlas is, because balances are changed in transactions.
- **Coming from the SQLite version:** `npm run db:import` copies `data/app.db` into an empty MongoDB and leaves the file as it was.
- **Backup:** `docker exec snake-stake-mongo sh -c 'mongodump --archive -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin' > backup.archive`
