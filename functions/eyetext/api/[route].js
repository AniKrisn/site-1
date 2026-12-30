// Eye Text: records plays, and hands back what other players made. Served at /eyetext/api/play, /chart and /stats.
// Needs two things in the Cloudflare Pages project: a D1 database bound as EYETEXT_DB, and a secret called EYETEXT_KEY for the stats page.
// Without them the game still works; it just has nobody to compare with. No names, cookies, addresses or browser details are kept.
const TABLE = [
  `CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, visit TEXT NOT NULL, link TEXT NOT NULL, kind TEXT NOT NULL,
    chart INTEGER, letters TEXT, score INTEGER, words INTEGER, longest INTEGER, lines INTEGER, before INTEGER, ms INTEGER, device TEXT)`,
  'CREATE INDEX IF NOT EXISTS events_chart ON events (kind, chart)',
];
const reply = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
// The table is made the first time it is needed.
async function withTable(db, work) {
  try { return await work(); }
  catch (e) { if (!/no such table/i.test(String(e))) throw e; await db.batch(TABLE.map(t => db.prepare(t))); return work(); }
}
const whole = (v, low, high) => Number.isInteger(v) && v >= low && v <= high ? v : null;
const KINDS = ['open', 'solve', 'start', 'finish', 'copy'];

async function play(request, db) {
  const from = request.headers.get('origin');
  if (from && from !== new URL(request.url).origin) return reply(null, 403);
  const text = await request.text(); if (text.length > 600) return reply(null, 413);
  let e; try { e = JSON.parse(text); } catch { return reply(null, 400); }
  if (!e || !KINDS.includes(e.kind) || !/^[a-z0-9]{8,16}$/.test(e.visit || '')) return reply(null, 400);
  const finish = e.kind === 'finish', letters = finish && /^[0-2]{6}$/.test(e.letters || '') ? e.letters : null, chart = whole(e.chart, 1, 999), score = finish ? whole(e.score, 0, 100) : null;
  if (finish && (!letters || !chart || score === null)) return reply(null, 400);
  await withTable(db, () => db.prepare('INSERT INTO events (at, visit, link, kind, chart, letters, score, words, longest, lines, before, ms, device) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(Date.now(), e.visit, ['day', 'daily', 'taps'].includes(e.link) ? e.link : 'main', e.kind, chart, letters, score, whole(e.words, 0, 9999), whole(e.longest, 0, 11), whole(e.lines, 0, 2), whole(e.before, 0, 999), whole(e.ms, 0, 3600000), e.device === 'phone' ? 'phone' : 'computer').run());
  return reply(null, 204);
}
async function chart(url, db) {
  const n = whole(+url.searchParams.get('n'), 1, 999); if (!n) return reply(null, 400);
  // Rounds with eight taps are only compared with each other, not with the earlier ones against a clock.
  const taps = url.searchParams.get('link') === 'taps';
  const { results } = await withTable(db, () => db.prepare(`SELECT letters, COUNT(*) AS n FROM events WHERE kind = 'finish' AND chart = ? AND link ${taps ? '=' : '<>'} 'taps' GROUP BY letters`).bind(n).all());
  return reply(results.map(r => [r.letters, r.n]));
}
async function same(a, b) {
  const hash = async t => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))), [x, y] = await Promise.all([hash(a), hash(b)]);
  return x.reduce((d, v, i) => d | (v ^ y[i]), 0) === 0;
}
async function stats(request, db, key) {
  if (!key || !(await same(request.headers.get('x-key') || '', key))) return reply(null, 401);
  const { results } = await withTable(db, () => db.prepare('SELECT at, visit, link, kind, chart, letters, score, words, longest, lines, before, ms, device FROM events ORDER BY id DESC LIMIT 20000').all());
  return reply(results);
}
export async function onRequest({ request, env, params }) {
  const db = env.EYETEXT_DB, url = new URL(request.url); if (!db) return reply(null, 503);
  try {
    if (params.route === 'play' && request.method === 'POST') return await play(request, db);
    if (params.route === 'chart' && request.method === 'GET') return await chart(url, db);
    if (params.route === 'stats' && request.method === 'GET') return await stats(request, db, env.EYETEXT_KEY);
    return reply(null, 404);
  } catch (e) { console.error(e); return reply(null, 500); }
}
