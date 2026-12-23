# Snake Stake
Snake game with stakes, wallet and admin screen (Next.js, SQLite). Demo money and M-Pesa **sandbox** only.

    npm install
    cp .env.example .env.local   # set ADMIN_PHONE
    npm run build && npm start

`npm test` checks the payout maths. `node seed.mjs` makes local test accounts (never run on a live database).
Taking real stakes requires a gambling licence.
