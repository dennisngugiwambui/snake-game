// Tournaments: pay an entry fee, play runs with no poisoned apple, and the best single run is your score.
// The owner reads the final table and then pays the prizes; nothing is paid by itself.
import { q, one, insert, tx } from './db.mjs';
import { must, whole, lockUser, debit, credit, markInvested, picked, unique } from './api.mjs';

const SPLIT_HELP = 'Prize shares look like 50,30,20 and add up to 100 or less';
const shares = (split) => split.split(',').map(Number);
/** Cents for 1st, 2nd, 3rd and so on. */
export const prizes = (t) => shares(t.split).map((pct) => Math.floor((t.prize * pct) / 100));
const phase = (t, now = Date.now()) => (t.status !== 'open' ? t.status : now < t.starts ? 'upcoming' : now < t.ends ? 'live' : 'ended');
export const isLive = async (id, on) => { const t = await one('SELECT * FROM tournaments WHERE id = ?', [id], on); return !!t && phase(t) === 'live'; };
/** Every entry of these tournaments, best first: highest score, then whoever reached it first. */
async function tables(ids) {
  if (!ids.length) return new Map();
  const [entries, runs] = await Promise.all([
    q('SELECT e.*, u.name, u.phone FROM entries e JOIN users u ON u.id = e.user_id WHERE e.tournament_id IN (?) ORDER BY e.id', [ids]),
    q("SELECT tournament_id, user_id, foods, ate, created, status FROM rounds WHERE tournament_id IN (?) ORDER BY id", [ids]),
  ]);
  const rows = entries.map((e) => {
    const mine = runs.filter((r) => r.tournament_id === e.tournament_id && r.user_id === e.user_id);
    const best = mine.reduce((b, r) => (r.foods > (b?.foods ?? 0) || (b && r.foods === b.foods && r.ate < b.ate) ? r : b), null);
    return { ...e, runs: mine.length, score: best?.foods ?? 0, at: best?.ate ?? 0, pace: best ? (best.ate - best.created) / best.foods / 1000 : null };
  });
  return new Map(ids.map((id) => {
    const all = rows.filter((r) => r.tournament_id === id).sort((a, b) => a.disqualified - b.disqualified || b.score - a.score || a.at - b.at || a.id - b.id);
    let rank = 0;
    for (const r of all) r.rank = !r.disqualified && r.score > 0 ? ++rank : null;
    return [id, all];
  }));
}

/** What one player sees: open tournaments, and finished ones they took part in.
 *  Nothing about anyone else is sent, not even how many entered: only their own score and position. */
export async function forPlayer(userId) {
  const list = await q("SELECT * FROM tournaments t WHERE t.status = 'open' OR EXISTS (SELECT 1 FROM entries e WHERE e.tournament_id = t.id AND e.user_id = ?) ORDER BY t.status <> 'open', t.ends, t.id LIMIT 12", [userId]);
  const by = await tables(list.map((t) => t.id));
  return list.map((t) => {
    const all = by.get(t.id), money = prizes(t), mine = all.find((r) => r.user_id === userId);
    // Before prizes are paid, "winning" is what this place would get if the tournament ended now.
    const win = !mine ? 0 : t.status === 'paid' ? mine.prize : t.status === 'open' && mine.rank ? money[mine.rank - 1] ?? 0 : 0;
    return { id: t.id, name: t.name, fee: t.fee, prize: t.prize, prizes: money, tries: t.tries, starts: t.starts, ends: t.ends, phase: phase(t),
      me: mine ? { rank: mine.rank, score: mine.score, winning: win, runs: mine.runs, disqualified: !!mine.disqualified } : null };
  });
}

/** Finished tournaments this player has not been told the outcome of yet. */
export async function results(userId) {
  const list = await q("SELECT t.* FROM tournaments t JOIN entries e ON e.tournament_id = t.id WHERE e.user_id = ? AND e.seen = 0 AND t.status <> 'open' ORDER BY t.resolved, t.id LIMIT 5", [userId]);
  const by = await tables(list.map((t) => t.id));
  return list.map((t) => {
    const mine = by.get(t.id).find((r) => r.user_id === userId);
    return { id: t.id, name: t.name, cancelled: t.status === 'cancelled',
      me: { rank: mine.rank, score: mine.score, prize: mine.prize, fee: mine.fee, disqualified: !!mine.disqualified } };
  });
}
/** The player has read the outcome. */
export async function resultSeen(u, { tournament }) {
  await q("UPDATE entries e JOIN tournaments t ON t.id = e.tournament_id SET e.seen = 1 WHERE e.user_id = ? AND t.id = ? AND t.status <> 'open'", [u.id, whole(tournament, 'Unknown tournament')]);
}

export async function forAdmin() {
  const list = await q("SELECT * FROM tournaments ORDER BY status <> 'open', ends DESC, id DESC LIMIT 100");
  const by = await tables(list.map((t) => t.id));
  return list.map((t) => {
    const all = by.get(t.id), money = prizes(t);
    return { id: t.id, name: t.name, fee: t.fee, prize: t.prize, prizes: money, split: t.split, tries: t.tries, starts: t.starts, ends: t.ends, phase: phase(t),
      collected: all.reduce((n, r) => n + r.fee, 0),
      entries: all.map((r) => ({ id: r.user_id, name: r.name, phone: r.phone, fee: r.fee, rank: r.rank, score: r.score, runs: r.runs, pace: r.pace, disqualified: !!r.disqualified,
        prize: t.status === 'paid' ? r.prize : r.rank ? money[r.rank - 1] ?? 0 : 0 })) };
  });
}

/** Transactions for the wallet list: entry fees, refunds and prizes. */
export async function money(userId) {
  const rows = await q('SELECT e.id, e.fee, e.prize, e.created, t.status, t.resolved, t.name FROM entries e JOIN tournaments t ON t.id = e.tournament_id WHERE e.user_id = ? ORDER BY e.id DESC LIMIT 20', [userId]);
  const line = (type, r, amount, created) => ({ type, id: r.id, amount, status: 'paid', created, note: null, ref: r.name, fee: 0 });
  return rows.flatMap((r) => [
    ...(r.fee ? [line('entry', r, -r.fee, r.created)] : []),
    ...(r.fee && r.status === 'cancelled' ? [line('refund', r, r.fee, r.resolved)] : []),
    ...(r.prize ? [line('prize', r, r.prize, r.resolved)] : []),
  ]);
}

const openTournament = async (id, on) => {
  const t = await one('SELECT * FROM tournaments WHERE id = ? FOR UPDATE', [whole(id, 'Unknown tournament')], on);
  must(t, 'Unknown tournament', 404);
  must(t.status === 'open', 'This tournament is closed', 409);
  return t;
};

/** Pay the fee from the real balance and take a place. */
export async function join(u, { tournament }) {
  must(!u.blocked, 'Your account is suspended. Contact support', 403);
  const twice = 'You are already in this tournament';
  await tx(async (on) => {
    await lockUser(u.id, on);
    const t = await openTournament(tournament, on);
    must(Date.now() < t.ends, 'This tournament has ended', 409);
    must(!(await one('SELECT id FROM entries WHERE tournament_id = ? AND user_id = ?', [t.id, u.id], on)), twice);
    if (t.fee) { await debit(u.id, t.fee, false, on); await markInvested(u.id, on); }
    await insert('entries', { tournament_id: t.id, user_id: u.id, fee: t.fee, created: Date.now() }, on);
  }).catch(unique(twice));
}

/** Checks a player may start a run now. Called inside the transaction that creates the round. */
export async function mayPlay(userId, id, on) {
  const t = await openTournament(id, on);
  must(phase(t) === 'live', Date.now() < t.starts ? 'This tournament has not started' : 'This tournament has ended', 409);
  const e = await one('SELECT * FROM entries WHERE tournament_id = ? AND user_id = ?', [t.id, userId], on);
  must(e, 'Enter the tournament first', 402);
  must(!e.disqualified, 'You have been removed from this tournament', 403);
  const used = await one('SELECT COUNT(*) AS n FROM rounds WHERE tournament_id = ? AND user_id = ?', [t.id, userId], on);
  must(!t.tries || used.n < t.tries, 'You have used all your runs', 402);
  return t;
}

/** The last moment a typed date and time means, in Kenyan time. */
function moment(value, what) {
  must(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value), `Choose when it ${what}`);
  return Date.parse(`${value}:00+03:00`);
}
export async function create({ name, fee, prize, split, tries, starts, ends }) {
  name = String(name ?? '').trim();
  must(name.length >= 3 && name.length <= 60, 'Name must be 3 to 60 characters');
  const entry = Number(fee), pot = Number(prize), runs = Number(tries);
  must(Number.isInteger(entry) && entry >= 0 && entry <= 100000, 'Entry fee must be 0 to 100,000');
  must(Number.isInteger(pot) && pot >= 1 && pot <= 10000000, 'Prize must be 1 to 10,000,000');
  must(Number.isInteger(runs) && runs >= 0 && runs <= 1000, 'Runs must be 0 (no limit) to 1,000');
  const parts = shares(String(split ?? ''));
  must(parts.length <= 10 && parts.every((p) => Number.isInteger(p) && p > 0) && parts.reduce((a, b) => a + b, 0) <= 100, SPLIT_HELP);
  const from = moment(starts, 'starts'), to = moment(ends, 'ends');
  must(to > from && to > Date.now(), 'The end must be after the start and in the future');
  await insert('tournaments', { name, fee: entry * 100, prize: pot * 100, split: parts.join(','), tries: runs, starts: from, ends: to, status: 'open', created: Date.now() });
}

/** Put picked players in without charging them. */
export async function invite({ tournament, ids }) {
  const people = await picked(undefined, ids);
  must(people.every((u) => !u.blocked), 'A suspended player cannot be invited');
  await tx(async (on) => {
    const t = await openTournament(tournament, on);
    must(Date.now() < t.ends, 'This tournament has ended', 409);
    for (const u of people) await q('INSERT IGNORE INTO entries (tournament_id, user_id, fee, created) VALUES (?, ?, 0, ?)', [t.id, u.id, Date.now()], on);
  });
}

export async function disqualify({ tournament, id, on: out }) {
  await tx(async (on) => {
    const t = await openTournament(tournament, on);
    const r = await q('UPDATE entries SET disqualified = ? WHERE tournament_id = ? AND user_id = ?', [out ? 1 : 0, t.id, whole(id, 'Unknown player')], on);
    must(r.affectedRows === 1, 'That player is not in this tournament', 404);
  });
}

/** Credit the prizes to the winners' balances. Only after the end, and only once. */
export function payOut({ tournament }) {
  return tx(async (on) => {
    const t = await openTournament(tournament, on);
    must(Date.now() >= t.ends, 'Wait until the tournament has ended');
    await q("UPDATE rounds SET status = 'abandoned' WHERE tournament_id = ? AND status = 'active'", [t.id], on);
    const amounts = prizes(t), winners = (await tables([t.id])).get(t.id).filter((r) => r.rank && r.rank <= amounts.length);
    for (const w of winners) {
      const amount = amounts[w.rank - 1];
      await q('UPDATE entries SET prize = ? WHERE id = ?', [amount, w.id], on);
      await credit(w.user_id, amount, false, on);
      await markInvested(w.user_id, on);
    }
    await q("UPDATE tournaments SET status = 'paid', resolved = ? WHERE id = ?", [Date.now(), t.id], on);
  });
}

/** Call it off: every fee goes back to the wallet it came from. */
export function cancel({ tournament }) {
  return tx(async (on) => {
    const t = await openTournament(tournament, on);
    await q("UPDATE rounds SET status = 'abandoned' WHERE tournament_id = ? AND status = 'active'", [t.id], on);
    for (const e of await q('SELECT user_id, fee FROM entries WHERE tournament_id = ? AND fee > 0', [t.id], on)) await credit(e.user_id, e.fee, false, on);
    await q("UPDATE tournaments SET status = 'cancelled', resolved = ? WHERE id = ?", [Date.now(), t.id], on);
  });
}
