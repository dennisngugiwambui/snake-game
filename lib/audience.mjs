// Who a promotion is for and when it may show. Plain logic, shared by the server, the dashboard and the tests.

/** `days` is how far back "new" and "away" look. */
export const AUDIENCES = {
  all: 'All players',
  selected: 'Players I pick',
  new: 'New players',
  never: 'Never deposited',
  depositors: 'Have deposited',
  away: 'Stopped playing',
};
/** No player is shown two promotions closer together than this. */
export const PROMO_GAP_MS = 30 * 60000;
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** u: { id, created, deposited, lastPlayed, blocked, noOffers }. p: { audience, days, ids }. */
export function inAudience(p, u, now = Date.now()) {
  // Never to a suspended player, or to one who turned offers off.
  if (u.blocked || u.noOffers) return false;
  const since = now - p.days * 864e5;
  if (p.audience === 'selected') return p.ids.includes(u.id);
  if (p.audience === 'new') return u.created > since;
  if (p.audience === 'never') return !u.deposited;
  if (p.audience === 'depositors') return !!u.deposited;
  if (p.audience === 'away') return u.created <= since && !(u.lastPlayed > since);
  return p.audience === 'all';
}

/** Inside its dates, on a chosen weekday and between the chosen hours, all in Kenyan time.
 *  Equal hours mean all day; a later start than end runs overnight. */
export function onNow(p, now = Date.now()) {
  if (!p.on || now < p.starts || now > p.ends) return false;
  const eat = new Date(now + 3 * 3600e3), h = eat.getUTCHours(), { fromHour: a, toHour: b } = p;
  if (!p.weekdays.includes(String(eat.getUTCDay()))) return false;
  return a === b || (a < b ? h >= a && h < b : h >= a || h < b);
}

/** view: what this player has already been shown of this promotion, if anything. */
export function due(p, view, now = Date.now()) {
  if (!view) return true;
  return view.shows < p.maxShows && !view.clicked && now - view.shown >= p.everyHours * 3600e3;
}
