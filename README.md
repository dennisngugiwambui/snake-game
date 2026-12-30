# Snake Arena
Snake game with stakes, wallet and admin screen (Next.js, MySQL or MariaDB). M-Pesa (Daraja paybill or till, or KCB Buni) is set up in the admin dashboard; until a live method is on, players cannot deposit. Deposits go through live methods only.

## Set up on a new computer

### 1. What you need
| Tool | Version | Check with |
|---|---|---|
| Node.js | 22 or newer | `node -v` |
| Docker, with Compose | any recent | `docker compose version` |
| Git | any | `git --version` |

Docker must be running. On Linux, if `docker ps` says permission denied, run `sudo usermod -aG docker $USER`, then sign out and in again. No Docker? Use any MySQL or MariaDB server, see [Database](#database).

### 2. Get the code and install
    git clone https://github.com/dennisngugiwambui/snake-game.git
    cd snake-game
    npm install

### 3. Create the database
    npm run db:env      # writes random database passwords to .env.local (once)
    npm run db:up       # starts MySQL in Docker
    npm run db:setup    # the database script: tables, rules, indexes, default settings

Success ends with `Database ready`. Port 3309 must be free.

### 4. Start the game
    npm run build
    npm start

Open **http://localhost:3000**. While changing code, use `npm run dev` instead of the two commands above.

### 5. Create the owner account
1. In the game, choose **Create account** and register your M-Pesa number with a 6-digit PIN.
2. In a second terminal, in the project folder, run `node admin.mjs 07XXXXXXXX` (your number). It prints the dashboard password once.
3. Sign in at **http://localhost:3000** with that number and password. Admins land on the dashboard.

For a quick look instead, `node seed.mjs` creates a test owner and a test player and saves their sign-ins to `test-accounts.txt`. Never run it on a live system.

### 6. Set up the business (in the dashboard)
1. **Stakes and odds:** level, minimum and maximum stake, withdrawal limits and fee.
2. **Payment methods:** add your M-Pesa paybill, till or KCB Buni keys. M-Pesa has to call your server back, so this needs a public `https://` address; it cannot confirm payments to `localhost`. Until a live method is on, players cannot deposit. Deposits go through live methods only; use **Test** to check a method's keys.

### Every day after that
    npm start                      # the database starts by itself with Docker
    npm run db:up                  # only if the database is stopped
    docker compose --env-file .env.local stop   # stop the database, keeping the data

After pulling an update: `npm install && npm run db:setup && npm run build`, then restart.

### If something goes wrong
| What you see | What to do |
|---|---|
| `The database is not set up` in the server output | `npm run db:setup` |
| `ECONNREFUSED ...3309` | Start Docker, then `npm run db:up` |
| `Access denied` | `.env.local` does not match the existing database. Restore the old `.env.local`, or delete the data and start over with `docker compose --env-file .env.local down -v` (**erases everything**) |
| `port is already allocated` | Another database is using 3309. Stop it first |
| Sign-in does not stick when opened from a phone | A production build needs `https://` on any address other than localhost |
| `No connection` in the game | The server is not running or the network dropped. The apple is counted once it returns |

## Demo and free stakes
Nobody gets either by signing up. Under **Rewards**, search for players, tick them and give one of these:
- **Demo money:** any amount, until a date. It cannot be withdrawn. It stays until that date or until you remove it, even if the player deposits.
- **Free stake:** a number of rounds at a set stake, until a date. The player pays nothing. Winnings above the stake go to the real balance and can be withdrawn; a lost round costs them nothing.

`npm run db:setup` withdraws demo money that earlier versions handed out automatically.

`npm test` checks the game, money and admin rules in a throwaway database. `node seed.mjs` makes local test accounts (never run on a live database).
Taking real stakes requires a gambling licence.

## Referrals
Each player has an invite link under **Account**. The referrer gets a share of the friend's first confirmed deposit (10% by default, **Stakes and odds → Referral bonus**, 0 switches it off). The bonus must be staked before it can be withdrawn.

## Terms, auto cash-out and auto bet
- **Terms and conditions** are at `/terms` (`app/terms/page.js`). The text is in `lib/terms.mjs`; the business name comes from **Business** in the dashboard. `/terms/print` is the PDF (`lib/terms-pdf.mjs`); `/terms` and the agree dialog show the same layout in a scrolling viewer (`app/PdfView.js`). Fill in the registration, address and licence details in that file, and have a lawyer check it. Players accept straight after sign-up, once they have scrolled to the end; accounts made earlier or added by the owner are asked before they can play or deposit.
- **Auto cash-out:** the player picks a multiplier and the server cashes out at the first apple that reaches it.
- **Auto bet:** 5 to 50 rounds at the same stake. The player still steers. It stops if they leave the screen or the stake or wallet would change.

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
- **Two-factor sign-in (optional):** under **Security** in the dashboard, scan the QR code with Google Authenticator. Lost the phone? `node admin.mjs <number>` on the server gives a new password and turns it off.
- Create an account with a number you will not play with, then run `node admin.mjs <your number>` on the server. It prints a password once. Run it again to reset a lost password.
- Everyone signs in on the same page: players with their PIN go to the game, admins with their password go to the dashboard. An account is one or the other, never both, so use a separate number for the admin. Nothing on the website can create an admin.
- Dashboard sessions end after 8 hours, or 30 minutes without activity. Five wrong passwords lock sign-in for 15 minutes.
- Every admin action is recorded under **Activity log**.
- In production, serve the site over https only, keep `.env.local` readable by the app alone and back up the database.

## Tournaments
- **Create** one under Tournaments in the admin dashboard: entry fee, prize money, how the prize is shared, runs per player, start and end.
- **Invite** by copying the link (the player signs in and pays from their balance), or **Add players** to put them in free.
- **Play:** no apple is poisoned. A player's score is the most apples eaten in one run; a tie goes to whoever reached it first.
- **Results:** once you pay or cancel, everyone who entered is told in the app: winners are congratulated, the rest are told they did not win. Players never see who else entered or how many: only their own score and position.
- **Pay:** after the end, check the final table, remove anyone who cheated, then press **Pay prizes**. Money goes to the winners' balances. **Cancel** returns every fee.
- **Cheating:** the server counts apples but does not see the snake, so a script could claim them. The table shows seconds per apple; check it before paying.

## Database
- `db/setup.mjs` is safe to run again after an update; it never removes data.
- **Another server:** create an empty MySQL 8 or MariaDB 10.11 database, set `DATABASE_URL` to it and run `npm run db:setup`. Add `?socket=/path/to/mysql.sock` to connect through a socket.
- **Backup:** `docker exec snake-stake-mysql sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" snakestake' > backup.sql`

## Hosting on cPanel
1. Build on your computer (`npm run build`) and upload `app lib db .next passenger.cjs package.json package-lock.json next.config.mjs admin.mjs` to a folder outside `public_html`.
2. In cPanel create a MySQL database and user, and put `DATABASE_URL` in the app folder's `.env.local`.
3. Under **Setup Node.js App** choose Node 22, production mode and the startup file `passenger.cjs`, then install the packages.
4. Run `node db/setup.mjs`, restart the app and force https.
