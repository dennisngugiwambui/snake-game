// Promotions the owner writes and sends to players. The rules about who and when are in audience.mjs.
import { q, one, insert } from './db.mjs';
import { must, whole, picked } from './api.mjs';
import { AUDIENCES, PROMO_GAP_MS, inAudience, onNow, due } from './audience.mjs';

const ACTIONS = ['none', 'play', 'deposit', 'cups'];
const IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
// The picture is left out of lists: it is large, and is fetched on its own.
const COLUMNS = 'id, title, body, button, action, style, audience, days, ids, starts, ends, from_hour, to_hour, weekdays, every_hours, max_shows, priority, enabled, image IS NOT NULL AS has_image, created';

const shape = (r) => ({ id: r.id, title: r.title, body: r.body, button: r.button, action: r.action, style: r.style, audience: r.audience, days: r.days,
  ids: r.ids ? r.ids.split(',').map(Number) : [], starts: r.starts, ends: r.ends, fromHour: r.from_hour, toHour: r.to_hour, weekdays: r.weekdays,
  everyHours: r.every_hours, maxShows: r.max_shows, priority: r.priority, on: !!r.enabled, hasImage: !!r.has_image, created: r.created });
const all = async (where = '') => (await q(`SELECT ${COLUMNS} FROM promotions ${where} ORDER BY priority DESC, id DESC`)).map(shape);
const content = (p) => ({ id: p.id, title: p.title, body: p.body, button: p.button, action: p.action, style: p.style, hasImage: p.hasImage });

/** The one promotion this player should be shown now, or null. */
export async function nextFor(u, now = Date.now()) {
  if (u.blocked || u.no_offers || !u.terms_at) return null;
  const live = (await all('WHERE enabled = 1')).filter((p) => onNow(p, now));
  if (!live.length) return null;
  const views = await q('SELECT * FROM promo_views WHERE user_id = ?', [u.id]);
  if (views.some((v) => now - v.shown < PROMO_GAP_MS)) return null;
  const facts = await one(`SELECT (SELECT COUNT(*) FROM deposits WHERE user_id = ? AND status = 'paid') AS deposited,
    (SELECT MAX(created) FROM rounds WHERE user_id = ?) AS lastPlayed`, [u.id, u.id]);
  const who = { id: u.id, created: u.created, ...facts };
  const p = live.find((x) => inAudience(x, who, now) && due(x, views.find((v) => v.promo_id === x.id), now));
  return p ? content(p) : null;
}

/** Counted only for the promotion the player is really due, so figures cannot be made up from a browser. */
export async function shown(u, { promo }) {
  if ((await nextFor(u))?.id !== Number(promo)) return;
  await q('INSERT INTO promo_views (promo_id, user_id, shows, shown) VALUES (?, ?, 1, ?) ON DUPLICATE KEY UPDATE shows = shows + 1, shown = VALUES(shown)', [Number(promo), u.id, Date.now()]);
}
/** A player who pressed the button is not shown that promotion again. */
export async function clicked(u, { promo }) {
  await q('UPDATE promo_views SET clicked = 1 WHERE promo_id = ? AND user_id = ?', [whole(promo, 'Unknown promotion'), u.id]);
}

export async function forAdmin() {
  const [list, counts] = await Promise.all([all(), q('SELECT promo_id, COUNT(*) AS players, SUM(shows) AS shows, SUM(clicked) AS clicks FROM promo_views GROUP BY promo_id')]);
  return list.map((p) => { const c = counts.find((x) => x.promo_id === p.id); return { ...p, players: c?.players ?? 0, shows: c?.shows ?? 0, clicks: c?.clicks ?? 0 }; });
}

const between = (v, lo, hi, msg) => { const n = Number(v); must(Number.isInteger(n) && n >= lo && n <= hi, msg); return n; };
/** A date and time field, read as Kenyan time. */
const moment = (v, msg) => { const t = Date.parse(`${v}:00+03:00`); must(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) && t > 0, msg); return t; };

/** Creates one, or changes it when an id is given. A missing image keeps the old one; an empty one removes it. */
export async function save(body) {
  const title = String(body.title ?? '').trim(), text = String(body.body ?? '').trim(), button = String(body.button ?? '').trim();
  must(title.length >= 3 && title.length <= 80, 'The title is 3 to 80 characters');
  must(text.length <= 300, 'Keep the message under 300 characters');
  must(ACTIONS.includes(body.action), 'Choose what the button does');
  must(body.action === 'none' || (button.length >= 2 && button.length <= 30), 'The button label is 2 to 30 characters');
  must(['modal', 'toast'].includes(body.style), 'Choose how it appears');
  must(Object.hasOwn(AUDIENCES, body.audience), 'Choose who sees it');
  const starts = moment(body.starts, 'Choose when it starts'), ends = moment(body.ends, 'Choose when it ends');
  must(ends > starts, 'It must end after it starts');
  const weekdays = [...new Set(String(body.weekdays ?? ''))].filter((d) => '0123456'.includes(d)).sort().join('');
  must(weekdays, 'Choose at least one day');
  const ids = body.audience === 'selected' ? (await picked(null, body.ids)).map((p) => p.id) : [];
  const image = body.image === undefined ? undefined : String(body.image) || null;
  must(!image || (image.length <= 550000 && IMAGE.test(image)), 'The picture must be a PNG, JPEG or WebP under 400 KB');
  const row = { title, body: text, button, action: body.action, style: body.style, audience: body.audience,
    days: between(body.days, 1, 365, 'Days must be 1 to 365'), ids: ids.join(','), starts, ends,
    from_hour: between(body.fromHour, 0, 23, 'Hours are 0 to 23'), to_hour: between(body.toHour, 0, 23, 'Hours are 0 to 23'), weekdays,
    every_hours: between(body.everyHours, 1, 720, 'Wait 1 to 720 hours before showing it again'),
    max_shows: between(body.maxShows, 1, 100, 'Show it 1 to 100 times'), priority: between(body.priority, 0, 9, 'Priority is 0 to 9'),
    ...(image === undefined ? {} : { image }) };
  if (!body.id) return void await insert('promotions', { ...row, created: Date.now() });
  must((await q('UPDATE promotions SET ? WHERE id = ?', [row, whole(body.id, 'Unknown promotion')])).affectedRows === 1, 'Unknown promotion', 404);
}
export async function toggle({ id, on }) {
  must((await q('UPDATE promotions SET enabled = ? WHERE id = ?', [on ? 1 : 0, whole(id, 'Unknown promotion')])).affectedRows === 1, 'Unknown promotion', 404);
}
export async function remove({ id }) {
  const who = whole(id, 'Unknown promotion');
  await q('DELETE FROM promo_views WHERE promo_id = ?', [who]);
  await q('DELETE FROM promotions WHERE id = ?', [who]);
}
/** The picture as bytes and its type, or null. */
export async function image(id) {
  const r = Number.isSafeInteger(Number(id)) ? await one('SELECT image FROM promotions WHERE id = ?', [Number(id)]) : null;
  const m = r?.image?.match(/^data:(image\/\w+);base64,(.*)$/);
  return m ? { type: m[1], bytes: Buffer.from(m[2], 'base64') } : null;
}
