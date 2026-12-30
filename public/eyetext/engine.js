// Rules of the game: chart making, word finding and scoring. No page code here.
const Engine = (() => {
  let words = [];
  const code = c => c.charCodeAt(0) - 97;
  function load(rows) {
    known = new Set([...TWO, ...rows.map(x => x[0])]);
    words = rows.map(([w, f]) => {
      const n = new Uint8Array(26); let mask = 0;
      for (const c of w) { n[code(c)]++; mask |= 1 << code(c); }
      return { w, f, mask, need: [...new Set(w)].map(c => [code(c), n[code(c)]]) };
    });
  }
  function rng(seed) {
    let a = (seed * 2654435761) >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  // Letters that get misread for one another. A spot always holds one whole group, so the player can know what is behind any letter.
  const GROUPS = ['efl', 'ocg', 'prb', 'tiy', 'nmh', 'vaw', 'szx', 'ujd'];
  const TWO = 'ad ah am an as at ax be by do ex go ha he hi id if in is it me my no of oh on or ox so to um up us we'.split(' ');
  const GIVEN = 'aunt bake band bank barn bath beat bird boat bold bone bowl cake calm camp card cart chat city clay clue coal coat coin cold corn crew dawn dear desk dirt dish duck dust east farm fast film fire fish flag flat fold folk ford fort game gate gift glad goal goat gold golf grid hair hand harp heat hero hike host hunt idea iron item join jump kind king lace lake lamp land lane late leaf lime line lion loan loud luck lunch mail maid mask math meal milk mind mint moth nail neat nest note oven pace page paid paint palm park path pear pine plan plot poet pond pony port pray race raid rail rain ramp rice ride ring road rock rope rose sail salt sand seal shoe shop side sign silk site skin slow snow soap soil song soup spin spot star stem swan swim tail tale tank taxi team tide time tiny town trip tube tuna turn unit vase vast view vine wage wake walk warm wave west wild wind wine wing wise wolf word yard yarn zone'.split(' ').filter(w => w.length === 4 && new Set(w).size === 4);
  let known = new Set(TWO);
  const spells = (sets, w = '') => w.length === sets.length ? (known.has(w) ? [w] : []) : [...sets[w.length]].flatMap(c => spells(sets, w + c));
  // A vowel on top, then lines of two and three look-alikes. Both can be made to spell a word, and neither does at the start.
  // Line four is a real word that the day gives you: its letters count, but they do not change.
  function chart(seed, o) {
    const r = rng(seed), pick = a => a[Math.floor(r() * a.length)];
    const given = pick(GIVEN);
    for (let tries = 0; ; tries++) {
      const bag = GROUPS.slice(), take = () => bag.splice(Math.floor(r() * bag.length), 1)[0], rows = [[take(), take()], [take(), take(), take()]];
      const open = rows.map(row => row.map(() => Math.floor(r() * 3)));
      if (tries < 5000 && rows.some((row, i) => !spells(row).length || known.has(row.map((g, j) => g[open[i][j]]).join('')))) continue;
      const slots = [{ line: 0, set: ['e', 'a', 'o'], start: 0 }];
      rows.forEach((row, i) => row.forEach((g, j) => slots.push({ line: i + 1, set: [...g], start: open[i][j] })));
      [...given].forEach(c => slots.push({ line: 3, set: [c], start: 0 }));
      return slots;
    }
  }
  const linesOf = letters => [letters.slice(1, 3), letters.slice(3, 6)].map(w => known.has(w) ? w : '');
  const uses = (line, o) => line === 0 ? o.top : 1;
  function find(slots, at, o) {
    const have = new Uint8Array(26); let mask = 0;
    slots.forEach((s, i) => { const c = code(s.set[at[i]]); have[c] += uses(s.line, o); mask |= 1 << c; });
    const out = [];
    next: for (const x of words) {
      if (x.mask & ~mask || x.w.length < o.min) continue;
      for (const [c, n] of x.need) if (have[c] < n) continue next;
      out.push(x);
    }
    return out;
  }
  const RARE = 36;
  // Awkward letters are worth more. Used by the 'hard' third category.
  const WORTH = { d: 2, g: 2, b: 3, c: 3, m: 3, p: 3, f: 4, h: 4, v: 4, w: 4, y: 4, k: 5, j: 8, x: 8, z: 8 };
  function tally(found, letters, o) {
    const top = letters[0];
    let long = null, rare = null, twice = 0; const byLen = Array(12).fill(0);
    for (const x of found) {
      byLen[x.w.length]++;
      if (!long || x.w.length > long.w.length || (x.w.length === long.w.length && x.f > long.f)) long = x;
      if (x.w.length >= 5 && (!rare || x.f < rare.f)) rare = x;
      if (x.w.split(top).length > 2) twice++;
    }
    return { byLen, count: found.length, long: long ? long.w.length : 0, longWord: long ? long.w : '', third: o.third === 'lines' ? linesOf(letters).filter(Boolean).length : o.third === 'twice' ? twice : o.third === 'hard' ? [...letters].reduce((n, c) => n + (WORTH[c] || 1), 0) : rare ? Math.max(1, RARE - rare.f) : 0, rareWord: rare ? rare.w : '' };
  }
  const score = (slots, at, o) => tally(find(slots, at, o), slots.map((s, i) => s.set[at[i]]).join(''), o);
  const share = (a, b) => b ? Math.min(100, Math.round(100 * a / b)) : 0;
  // Longest word and number of words are worth up to 100 each, the two word-lines up to 80 together.
  const LINES = .8;
  function points(t, best) {
    const p = [share(t.long, best.long), share(t.count, best.count), Math.round(share(t.third, best.third) * LINES)];
    return { p, total: p[0] + p[1] + p[2] };
  }
  // Looks at every chart when there are few enough, otherwise climbs from many random starts.
  function solve(slots, o, seed) {
    const n = slots.reduce((a, s) => a * s.set.length, 1), all = [], seen = new Map();
    const get = at => { const k = at.join(); if (!seen.has(k)) { const t = score(slots, at, o); t.at = at.slice(); seen.set(k, t); all.push(t); } return seen.get(k); };
    const exact = true;
    for (let k = 0; k < n; k++) { let q = k; get(slots.map(s => { const v = q % s.set.length; q = (q - v) / s.set.length; return v; })); }
    const best = { count: 0, long: 0, third: 0 };
    for (const t of all) for (const k in best) best[k] = Math.max(best[k], t[k]);
    // The most words of each length that any chart can make. The page colours each line against this.
    best.byLen = all[0].byLen.map((_, n) => Math.max(...all.map(t => t.byLen[n])));
    let top = null; for (const t of all) { t.total = points(t, best).total; if (!top || t.total > top.total) top = t; }
    return { best, top, exact, charts: n, totals: exact ? all.map(t => t.total).sort((a, b) => a - b) : null, all };
  }
  // Makes sure the best chart can be reached in this many taps, by starting some letters one tap away from it instead of two.
  function within(slots, goal, taps) {
    const away = (s, i) => (goal[i] - s.start + s.set.length) % s.set.length, free = slots.filter(s => s.set.length > 1);
    for (const s of free) {
      if (free.reduce((n, x) => n + away(x, slots.indexOf(x)), 0) <= taps) break;
      const i = slots.indexOf(s), was = s.start; if (away(s, i) < 2) continue;
      s.start = (goal[i] + 2) % 3; if (linesOf(slots.map(x => x.set[x.start]).join('')).some(Boolean)) s.start = was;
    }
  }
  return { GROUPS, within, linesOf, spells, load, chart, find, tally, points, solve, uses, get size() { return words.length; } };
})();
if (typeof module !== 'undefined') module.exports = Engine;
