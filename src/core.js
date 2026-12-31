/*
 * Fair Giveaway: the logic, with no page and no network in it.
 * Works in a browser (window.FairDraw) and in Node (require).
 *
 *   parseList(text)            pasted text or CSV  -> comments
 *   evaluate(comments, rules)  comments            -> who takes part and why others do not
 *   makeDraw(options)          who takes part      -> a locked list with a fingerprint
 *   finishDraw(draw, random)   + a random value    -> a record with the winners
 *   verifyRecord(record)       record              -> the same computation again, step by step
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FairDraw = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const FORMAT = 'fair-draw/1';

  // The public random numbers of the drand "quicknet" network: a new one every 3 seconds.
  const DRAND = {
    chain: '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971',
    genesis: 1692803367, // seconds since 1970
    period: 3,
    base: 'https://api.drand.sh/',
  };

  // ---------------------------------------------------------------- SHA-256
  // Own copy: crypto.subtle is missing on pages opened without https.
  const K = [];
  const H0 = [];
  (function constants() {
    // First 32 bits of the fractional parts of cube and square roots of primes.
    const prime = (n) => { for (let d = 2; d * d <= n; d++) if (n % d === 0) return false; return true; };
    const frac = (x) => ((x - Math.floor(x)) * 4294967296) | 0;
    for (let n = 2; K.length < 64; n++) {
      if (!prime(n)) continue;
      if (H0.length < 8) H0.push(frac(Math.sqrt(n)));
      K.push(frac(Math.cbrt(n)));
    }
  })();

  function sha256Bytes(bytes) {
    const h = H0.slice();
    const length = bytes.length;
    const data = new Uint8Array(((length + 8) >> 6) * 64 + 64);
    data.set(bytes);
    data[length] = 0x80;
    const view = new DataView(data.buffer);
    view.setUint32(data.length - 8, Math.floor(length / 536870912));
    view.setUint32(data.length - 4, (length << 3) >>> 0);
    const w = new Int32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let at = 0; at < data.length; at += 64) {
      for (let i = 0; i < 16; i++) w[i] = view.getInt32(at + i * 4);
      for (let i = 16; i < 64; i++) {
        const a = w[i - 15], b = w[i - 2];
        const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
        const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, x] = h;
      for (let i = 0; i < 64; i++) {
        const t1 = (x + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        x = g; g = f; f = e; e = (d + t1) | 0;
        d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      [a, b, c, d, e, f, g, x].forEach((v, i) => { h[i] = (h[i] + v) | 0; });
    }
    return h.map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
  }
  const sha256 = (text) => sha256Bytes(new TextEncoder().encode(text));
  const fromHex = (hex) => Uint8Array.from(hex.match(/../g) || [], (p) => parseInt(p, 16));

  // ---------------------------------------------------------------- names
  const NAME = /^[a-z0-9._]{1,30}$/;

  /** "@Demo_Dana," -> "demo_dana"; null when it cannot be an account name. */
  function cleanName(raw) {
    const name = String(raw == null ? '' : raw)
      .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
      .trim().replace(/^@/, '').replace(/[.,:;]+$/, '').toLowerCase();
    return NAME.test(name) && /[a-z0-9_]/.test(name) ? name : null;
  }

  /** Accounts tagged in a comment, each one once. E-mail addresses are not tags. */
  function tagged(text) {
    const found = new Set();
    for (const m of String(text).matchAll(/(^|[^A-Za-z0-9._])@([A-Za-z0-9._]{1,30})/g)) {
      const name = cleanName(m[2]);
      if (name) found.add(name);
    }
    return [...found];
  }

  const words = (text) => ' ' + String(text).normalize('NFKC').toLowerCase().replace(/ё/g, 'е')
    .replace(/@[a-z0-9._]+/g, ' ').split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ') + ' ';

  /** Whole words only; "алмат*" also matches "алматы" and "алмате". */
  function hasWord(prepared, word) {
    const open = /\*\s*$/.test(word);
    const w = words(word).trimEnd();
    return w.trim() !== '' && prepared.includes(open ? w : w + ' ');
  }

  // ---------------------------------------------------------------- reading a list
  const USER_HEADERS = ['username', 'user name', 'user', 'author', 'owner', 'account', 'login', 'nick', 'nickname',
    'handle', 'ник', 'никнейм', 'аккаунт', 'автор', 'логин', 'пользователь', 'имя пользователя', 'участник'];
  const TEXT_HEADERS = ['comment', 'comment text', 'text', 'message', 'content', 'комментарий', 'текст', 'текст комментария'];
  const GROUP_HEADERS = ['group', 'city', 'группа', 'город'];

  function splitTable(text, delimiter) {
    const rows = [];
    let row = [], cell = '', quoted = false, line = 1, start = 1;
    const endRow = () => { row.push(cell); rows.push({ cells: row, line: start }); row = []; cell = ''; start = line; };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '\n') line++;
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"' && cell === '') quoted = true;
      else if (c === delimiter) { row.push(cell); cell = ''; }
      else if (c === '\n') endRow();
      else cell += c;
    }
    if (cell !== '' || row.length) endRow();
    return { rows: rows.filter((r) => r.cells.some((x) => x.trim())), open: quoted };
  }

  function readTable(text) {
    const first = text.split('\n').find((l) => l.trim()) || '';
    for (const delimiter of ['\t', ';', ',']) {
      if (!first.includes(delimiter)) continue;
      const { rows, open } = splitTable(text, delimiter);
      const head = rows[0].cells.map((c) => c.trim().toLowerCase().replace(/[_-]+/g, ' '));
      const find = (names) => names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1;
      const user = find(USER_HEADERS);
      const comment = find(TEXT_HEADERS);
      const group = find(GROUP_HEADERS);
      if (user < 0 && delimiter !== '\t') continue;
      const out = { format: 'table', comments: [], problems: [] };
      for (const { cells, line } of user < 0 ? rows : rows.slice(1)) {
        const name = cleanName(cells[Math.max(user, 0)]);
        if (!name) { out.problems.push({ line, text: cells.join(' ').trim() }); continue; }
        out.comments.push({
          user: name, line,
          text: user < 0 ? cells.slice(1).join(' ').trim() : (cells[comment] || '').trim(),
          group: (cells[group] || '').trim().replace(/\s+/g, ' '),
        });
      }
      if (open) out.problems.push({ line: rows[rows.length - 1].line, text: '"' });
      return out;
    }
    return null;
  }

  // "2d", "3 h", "5 нед.", "1 дн." on a line of its own, as on a copied comments page.
  const AGE = /^\d{1,3}\s?(s|m|h|d|w|y|sec|min|с|сек|м|мин|ч|д|дн|н|нед|г)\.?$/i;
  const TAIL = /^(reply|ответить|жауап беру|like|нравится|see translation|показать перевод|\d[\d\s.,]*\s?(likes?|отмет\S*.*|нравится)|(view|hide|показать|скрыть|посмотреть)\b.*(repl|ответ).*|.*'s profile picture|фото профиля.*)$/iu;

  function readCopiedPage(lines) {
    const starts = [];
    lines.forEach((l, i) => {
      if (!AGE.test(l.text)) return;
      const before = lines[i - 1];
      if (before && cleanName(before.text)) starts.push(i - 1);
    });
    if (!starts.length || starts[0] > 3) return null;
    return {
      format: 'page', problems: [],
      comments: starts.map((s, n) => {
        const body = [];
        for (let i = s + 2; i < (starts[n + 1] ?? lines.length); i++) {
          if (TAIL.test(lines[i].text)) break;
          body.push(lines[i].text);
        }
        return { user: cleanName(lines[s].text), text: body.join(' '), group: '', line: lines[s].line };
      }),
    };
  }

  /**
   * Understands four layouts: a CSV/TSV table with a header, cells copied from a
   * spreadsheet, a copied comments page, and "name comment" lines.
   * Lines it cannot read are returned in problems, never dropped in silence.
   */
  function parseList(input) {
    const text = String(input).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
    const lines = text.split('\n').map((t, i) => ({ text: t.trim(), line: i + 1 })).filter((l) => l.text);
    if (!lines.length) return { format: 'empty', comments: [], problems: [] };
    const known = readTable(text) || readCopiedPage(lines);
    if (known) return known;
    const out = { format: 'lines', comments: [], problems: [] };
    for (const { text: t, line } of lines) {
      const [, head, rest] = t.match(/^(\S+)\s*([\s\S]*)$/);
      const name = cleanName(head);
      if (name) out.comments.push({ user: name, text: rest, group: '', line });
      else out.problems.push({ line, text: t });
    }
    return out;
  }

  // ---------------------------------------------------------------- rules
  /**
   * rules: { minFriends, groups: [{name, words}], excluded: [name], links: [[name, name]], placed: {name: group} }
   * One person is one entrant: repeats of an account are merged, linked accounts too.
   * For linked accounts the first one that meets every rule takes part.
   */
  function evaluate(comments, rules) {
    const r = Object.assign({ minFriends: 0, groups: [], excluded: [], links: [], placed: {} }, rules);
    const accounts = new Map();
    for (const c of comments) {
      let a = accounts.get(c.user);
      if (!a) accounts.set(c.user, a = { user: c.user, count: 0, texts: [], cells: [], friends: new Set() });
      a.count++;
      if (c.text) a.texts.push(c.text);
      if (c.group) a.cells.push(c.group);
      tagged(c.text).forEach((f) => a.friends.add(f));
    }

    // Linked accounts -> one key per person.
    const parent = new Map();
    const key = (u) => { while (parent.has(u)) u = parent.get(u); return u; };
    for (const link of r.links) {
      const names = link.map(cleanName).filter(Boolean);
      for (const n of names.slice(1)) if (key(n) !== key(names[0])) parent.set(key(n), key(names[0]));
    }

    // Groups come from the organiser, or from the table's own column.
    let groups = r.groups.filter((g) => g.name.trim())
      .map((g) => ({ name: oneLine(g.name), words: g.words && g.words.length ? g.words : [g.name] }));
    if (!groups.length) {
      const names = new Map();
      for (const a of accounts.values()) for (const c of a.cells) if (!names.has(c.toLowerCase())) names.set(c.toLowerCase(), c);
      groups = [...names.values()].map((name) => ({ name, words: [name] }));
    }

    const excluded = new Set(r.excluded.map(cleanName).filter(Boolean).map(key));
    const list = [...accounts.values()].map((a) => {
      const person = key(a.user);
      const friends = [...a.friends].filter((f) => key(f) !== person);
      let group = '', status = 'in', found = [];
      if (groups.length) {
        const placed = r.placed[a.user];
        if (groups.some((g) => g.name === placed)) found = [placed];
        else {
          const text = words((a.cells.length ? a.cells : a.texts).join(' \n ')); // the table's own column wins over the comment
          found = groups.filter((g) => [g.name].concat(g.words).some((w) => hasWord(text, w))).map((g) => g.name);
        }
        if (found.length === 1) group = found[0];
        else status = found.length ? 'many-groups' : 'no-group';
      }
      if (friends.length < r.minFriends) status = 'few-friends';
      if (excluded.has(person)) status = 'excluded';
      return { user: a.user, person, count: a.count, texts: a.texts, friends, group, status, sameAs: null };
    });
    const chosen = new Map();
    for (const a of list) if (a.status === 'in' && !chosen.has(a.person)) chosen.set(a.person, a.user);
    for (const a of list) {
      const other = chosen.get(a.person);
      if (other && other !== a.user) { a.status = 'linked'; a.sameAs = other; }
    }

    const entrants = groups.length ? groups.map((g) => ({ name: g.name, entrants: [] })) : [{ name: '', entrants: [] }];
    for (const a of list) if (a.status === 'in') entrants.find((g) => g.name === a.group).entrants.push(a.user);
    entrants.forEach((g) => g.entrants.sort());
    return {
      accounts: list, groups: entrants,
      totals: {
        comments: comments.length, accounts: list.length,
        entrants: list.filter((a) => a.status === 'in').length,
      },
    };
  }

  /** Names that differ only in digits, dots and underscores. A hint for the organiser, never a decision. */
  function similarNames(names) {
    const by = new Map();
    for (const n of names) {
      const bare = n.replace(/[0-9._]/g, '');
      if (bare.length < 5) continue;
      by.set(bare, (by.get(bare) || []).concat(n));
    }
    return [...by.values()].filter((g) => g.length > 1);
  }

  // ---------------------------------------------------------------- the draw
  const oneLine = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

  /** The exact text whose SHA-256 is the fingerprint. */
  function canonical(d) {
    const source = d.source.type === 'drand' ? `drand ${d.source.chain} ${d.source.round}` : 'device';
    const lines = [FORMAT, `title=${d.title}`, `source=${source}`, `winners=${d.winners}`, `reserves=${d.reserves}`];
    for (const g of d.groups) lines.push(`group=${g.name}`, ...g.entrants);
    return lines.join('\n') + '\n';
  }

  function makeDraw({ title, groups, winners = 1, reserves = 0, source = { type: 'device' }, notes = {}, now = new Date() }) {
    const draw = {
      format: FORMAT, title: oneLine(title),
      lockedAt: now.toISOString(), source: Object.assign({}, source),
      winners, reserves,
      groups: groups.filter((g) => g.entrants.length).map((g) => ({ name: oneLine(g.name), entrants: g.entrants.slice().sort() })),
      notes,
    };
    const wrong = shapeError(draw);
    if (wrong) throw new Error(wrong);
    draw.fingerprint = sha256(canonical(draw));
    return draw;
  }

  function shapeError(d) {
    const whole = (n, min) => Number.isInteger(n) && n >= min && n <= 1000;
    if (!d || typeof d !== 'object' || d.format !== FORMAT) return 'format';
    if (typeof d.title !== 'string' || d.title !== oneLine(d.title)) return 'title';
    if (!whole(d.winners, 1) || !whole(d.reserves, 0)) return 'numbers';
    if (!d.source || !['device', 'drand'].includes(d.source.type)) return 'source';
    if (d.source.type === 'drand' && !(d.source.chain === DRAND.chain && Number.isInteger(d.source.round) && d.source.round > 0)) return 'source';
    if (!Array.isArray(d.groups) || !d.groups.length) return 'empty';
    const seen = new Set(), names = new Set();
    for (const g of d.groups) {
      if (!g || typeof g.name !== 'string' || g.name !== oneLine(g.name) || names.has(g.name)) return 'groups';
      names.add(g.name);
      if (!Array.isArray(g.entrants) || !g.entrants.length) return 'empty';
      let last = '';
      for (const e of g.entrants) {
        if (typeof e !== 'string' || !NAME.test(e) || e <= last || seen.has(e)) return 'entrants';
        seen.add(e);
        last = e;
      }
    }
    return null;
  }

  const isRandom = (hex) => typeof hex === 'string' && /^[0-9a-f]{64}$/.test(hex);

  /** Every place in every group gets its own number, with equal chances for each entrant left. */
  function pick(draw, random) {
    return draw.groups.map((g, groupIndex) => {
      const left = g.entrants.map((user, i) => ({ user, number: i + 1 }));
      const places = [];
      for (let place = 0; place < draw.winners + draw.reserves && left.length; place++) {
        const n = BigInt(left.length);
        const limit = (1n << 64n) - ((1n << 64n) % n); // above it the remainder would favour the first names
        let value;
        for (let attempt = 0; ; attempt++) {
          value = BigInt('0x' + sha256(`${random}|${draw.fingerprint}|${groupIndex}|${place}|${attempt}`).slice(0, 16));
          if (value < limit) break;
        }
        places.push(left.splice(Number(value % n), 1)[0]);
      }
      return { group: g.name, winners: places.slice(0, draw.winners), reserves: places.slice(draw.winners) };
    });
  }

  function finishDraw(draw, random, now = new Date()) {
    if (!isRandom(random)) throw new Error('random');
    return Object.assign({}, draw, { random, drawnAt: now.toISOString(), result: pick(draw, random) });
  }

  function deviceRandom() {
    const bytes = new Uint8Array(32);
    globalThis.crypto.getRandomValues(bytes);
    return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // ---------------------------------------------------------------- public number
  const roundTime = (round) => new Date((DRAND.genesis + (round - 1) * DRAND.period) * 1000);
  /** The first round that appears at this moment or after it. */
  const roundAt = (date) => Math.max(1, Math.ceil((date.getTime() / 1000 - DRAND.genesis) / DRAND.period) + 1);
  const roundUrl = (round) => `${DRAND.base}${DRAND.chain}/public/${round}`;

  /** Takes the answer of roundUrl (object or pasted text). Returns the random value or throws. */
  function readRound(answer, round) {
    let a = answer;
    if (typeof a === 'string') { try { a = JSON.parse(a); } catch (e) { throw new Error('answer'); } }
    if (!a || !/^[0-9a-f]{96}$/.test(a.signature || '')) throw new Error('answer');
    if (a.round !== round) throw new Error('round');
    const random = sha256Bytes(fromHex(a.signature)); // this is how drand itself makes randomness
    if (a.randomness !== undefined && a.randomness !== random) throw new Error('answer');
    return random;
  }

  // ---------------------------------------------------------------- checking
  /** Repeats the whole computation. Returns { ok, reason, fingerprint, checks }. */
  function verifyRecord(input) {
    let rec = input;
    if (typeof rec === 'string') { try { rec = JSON.parse(rec); } catch (e) { return { ok: false, reason: 'json', checks: [] }; } }
    const wrong = shapeError(rec);
    if (wrong) return { ok: false, reason: wrong, checks: [] };
    if (!isRandom(rec.random)) return { ok: false, reason: 'random', checks: [] };
    const fingerprint = sha256(canonical(rec));
    const result = pick(Object.assign({}, rec, { fingerprint }), rec.random);
    const flat = (x) => Array.isArray(x) ? JSON.stringify(x.map((g) => [g && g.group,
      ...['winners', 'reserves'].map((k) => (g && Array.isArray(g[k]) ? g[k] : []).map((p) => [p && p.user, p && p.number]))])) : '';
    const checks = [
      { name: 'list', ok: fingerprint === rec.fingerprint },
      { name: 'result', ok: flat(result) === flat(rec.result) },
    ];
    if (rec.source.type === 'drand') checks.push({ name: 'before', ok: new Date(rec.lockedAt) < roundTime(rec.source.round) });
    return { ok: checks.every((c) => c.ok), reason: null, fingerprint, result, checks, record: rec };
  }

  return {
    FORMAT, DRAND, sha256, cleanName, tagged, parseList, evaluate, similarNames, canonical, makeDraw, finishDraw,
    deviceRandom, roundTime, roundAt, roundUrl, readRound, verifyRecord,
  };
});
