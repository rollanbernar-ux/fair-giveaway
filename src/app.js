/* The page: reads the fields, shows what core.js worked out, keeps the draft on this device. */
(function () {
  'use strict';
  const F = window.FairDraw;
  const TEXTS = window.FairTexts;
  const $ = (id) => document.getElementById(id);
  const PAGE = 20;
  const STORE = 'fair-giveaway-1';

  const SAMPLE = {
    ru: { groups: 'Алматы: алматы, алмат*\nАктобе: актобе, ақтөбе',
      list: `demo_aigul Алматы @demo_friend1 @demo_friend2
demo_ruslan Хочу выиграть! Актобе @demo_friend3
demo_aigul Ещё раз участвую @demo_friend4
demo.timur г. Алматы, зову @demo_friend5
demo_dana1 Алматы @demo_friend6
demo_dana_1 Алматы @demo_friend7
demo_sofia Какая красота!
demo_arman Актобе @demo_friend8 @demo_friend9
demo_shop Удачи всем, Алматы @demo_friend10
demo_olga из Алматы @demo_friend11
demo_marat ждём итоги @demo_friend12`, excluded: 'demo_shop', title: 'Пример розыгрыша' },
    en: { groups: 'Almaty: almaty\nAktobe: aktobe',
      list: `demo_aigul Almaty @demo_friend1 @demo_friend2
demo_ruslan I want to win! Aktobe @demo_friend3
demo_aigul Me again @demo_friend4
demo.timur From Almaty, with @demo_friend5
demo_dana1 Almaty @demo_friend6
demo_dana_1 Almaty @demo_friend7
demo_sofia So pretty!
demo_arman Aktobe @demo_friend8 @demo_friend9
demo_shop Good luck everyone, Almaty @demo_friend10
demo_olga Almaty @demo_friend11
demo_marat Waiting for the result @demo_friend12`, excluded: 'demo_shop', title: 'Example giveaway' },
  };

  const blank = () => ({ list: '', groups: '', excluded: '', friends: 0, winners: 1, reserves: 0, title: '', source: 'device', time: '', links: [], apart: [], placed: {} });
  const sample = (lang) => Object.assign(blank(), SAMPLE[lang], { friends: 1, reserves: 1, sample: true });

  // ---------------------------------------------------------------- saved on this device only
  const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { return {}; } })();
  let lang = saved.lang || ((navigator.languages || [navigator.language]).some((l) => /^(ru|kk|ky|uk|be|uz|tg)\b/i.test(l)) ? 'ru' : document.documentElement.dataset.defaultLang || 'en');
  let draft = saved.draft ? Object.assign(blank(), saved.draft) : sample(lang);
  let draw = saved.draw || null;           // a locked list that waits for its number
  let record = saved.record || null;       // a finished draw
  let counts = saved.counts || {};         // how many times each list was drawn here
  let cleared = null;
  let filter = 'all', query = '', shown = PAGE;
  const ticks = new Set();
  let view, parsed;

  function save() {
    try { localStorage.setItem(STORE, JSON.stringify({ lang, draft, draw, record, counts })); } catch (e) { /* private mode: the page still works */ }
  }

  // ---------------------------------------------------------------- small helpers
  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m));
  const t = (k, v) => fill(k.split('.').reduce((o, p) => o[p], TEXTS[lang]), v);
  const plural = (k, n) => {
    const forms = TEXTS[lang][k];
    return fill(forms[new Intl.PluralRules(lang).select(n)] || forms.many || forms.other, { n });
  };
  // All text goes in as text, so nothing in a pasted list can become markup.
  function el(tag, props, ...children) {
    const e = Object.assign(document.createElement(tag), props);
    return put(e, ...children);
  }
  function put(e, ...children) {
    e.replaceChildren(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== ''));
    return e;
  }
  // A button that never submits anything.
  const button = (text, onclick, className = '') => el('button', { type: 'button', className, onclick }, text);
  const when = (d) => new Date(d).toLocaleString(lang, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
  const localInput = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const inGroup = (g) => (g ? ` (${g})` : '');
  const size = (d) => d.groups.reduce((n, g) => n + g.entrants.length, 0);

  function copyButton(label, text, className) {
    const b = button(label, () => {
      const done = (k) => { b.textContent = t(k); setTimeout(() => { b.textContent = label; }, 2200); };
      try { navigator.clipboard.writeText(text).then(() => done('copied'), () => done('copyFail')); } catch (e) { done('copyFail'); }
    }, className);
    return b;
  }

  // ---------------------------------------------------------------- draft
  const NUMBERS = ['friends', 'winners', 'reserves'];
  const FIELDS = ['list', 'groups', 'excluded', 'title'];

  function readGroups(text) {
    const seen = new Set();
    return text.split('\n').map((line) => {
      const at = line.indexOf(':');
      const name = (at < 0 ? line : line.slice(0, at)).replace(/\s+/g, ' ').trim();
      return { name, words: at < 0 ? [] : line.slice(at + 1).split(',').map((w) => w.trim()).filter(Boolean) };
    }).filter((g) => g.name && !seen.has(g.name) && seen.add(g.name));
  }

  function work() {
    parsed = F.parseList(draft.list);
    view = F.evaluate(parsed.comments, {
      minFriends: Math.max(0, draft.friends || 0), groups: readGroups(draft.groups),
      excluded: draft.excluded.split(/[\s,;]+/), links: draft.links, placed: draft.placed,
    });
  }

  function putFields() {
    FIELDS.concat(NUMBERS).forEach((k) => { $(k).value = Number.isNaN(draft[k]) ? '' : draft[k]; });
    $('s-drand').checked = draft.source === 'drand';
    $('s-device').checked = draft.source === 'device';
    $('time').value = draft.time;
  }

  // ---------------------------------------------------------------- drawing the page
  function words() {
    document.documentElement.lang = lang;
    document.title = t('title');
    document.querySelectorAll('[data-t]').forEach((e) => { e.textContent = t(e.dataset.t); });
    $('lang').textContent = t('other');
    $('lang').lang = lang === 'ru' ? 'en' : 'ru';
    $('search').placeholder = t('search');
    $('search').setAttribute('aria-label', t('search'));
    $('title').placeholder = t('drawTitleHint');
  }

  let rolling = null;
  function ticket() {
    if (rolling) return;
    const print = (label, big, small) => {
      $('t-label').textContent = label; $('t-big').textContent = big; $('t-small').textContent = small;
      $('t-big').classList.toggle('long', String(big).length > 9);
    };
    if (record) {
      const w = record.result.map((g) => g.winners.map((p) => '@' + p.user).join(', '));
      print(t('ticketWinner'), w.length === 1 ? w[0] : record.result.map((g, i) => `${g.group}: ${w[i]}`).join('\n'), record.title);
      $('t-big').style.whiteSpace = 'pre-line';
    } else if (draw) print(t('ticketWaiting'), when(F.roundTime(draw.source.round)), '');
    else if (!view.totals.comments) print('', t('ticketEmpty'), '');
    else print(t('ticketTake'), view.totals.entrants, t('ticketOf', { c: view.totals.comments, a: view.totals.accounts, o: view.totals.accounts - view.totals.entrants }));
  }

  function reason(a) {
    return t('status.' + a.status, { s: '@' + a.sameAs, f: a.friends.length, m: draft.friends });
  }

  function people() {
    const box = $('people');
    const names = view.groups.map((g) => g.name).filter(Boolean);
    const q = query.trim().replace(/^@/, '').toLowerCase();
    const list = view.accounts.filter((a) => (filter === 'all' || (filter === 'in') === (a.status === 'in')) && a.user.includes(q));
    put(box, ...list.slice(0, shown).map((a, i) => {
      const id = 'tick-' + i;
      const tick = el('input', { type: 'checkbox', id, checked: ticks.has(a.user), onchange: () => { ticks[tick.checked ? 'add' : 'delete'](a.user); picked(); } });
      tick.setAttribute('aria-label', t('pickLabel', { u: a.user }));
      let choose = null;
      if (names.length && a.status !== 'excluded' && a.status !== 'linked') {
        choose = el('select', { onchange: () => { if (choose.value) draft.placed[a.user] = choose.value; else delete draft.placed[a.user]; refresh(); } },
          el('option', { value: '' }, t('noGroupOption')), names.map((n) => el('option', { value: n }, n)));
        choose.value = a.group;
        choose.setAttribute('aria-label', t('groupFor', { u: a.user }));
      }
      return el('li', { className: a.status === 'in' ? '' : 'off' },
        el('label', { className: 'tick', htmlFor: id }, tick),
        el('div', {}, el('b', {}, '@' + a.user), el('span', { className: 'why' }, reason(a)),
          el('span', {}, plural('comments', a.count) + (a.texts[0] ? ': ' + a.texts.join(' / ').slice(0, 90) : ''))),
        choose || el('i'));
    }));
    if (!list.length) box.append(el('li', { className: 'none' }, t('nobody')));
    $('more').hidden = list.length <= shown;
    $('more').textContent = t('more', { n: Math.min(PAGE, list.length - shown) });
    put($('filter'), ...['all', 'in', 'out'].map((k) => {
      const n = k === 'all' ? view.totals.accounts : k === 'in' ? view.totals.entrants : view.totals.accounts - view.totals.entrants;
      const b = button(`${t(k)} ${n}`, () => { filter = k; shown = PAGE; people(); });
      b.setAttribute('aria-pressed', filter === k);
      return b;
    }));
    picked();
  }

  function picked() {
    for (const u of ticks) if (!view.accounts.some((a) => a.user === u)) ticks.delete(u);
    const names = [...ticks];
    const box = $('picked');
    box.hidden = !names.length;
    const act = (fn) => () => { fn(); ticks.clear(); refresh(); };
    const out = new Set(draft.excluded.split(/[\s,;]+/).map(F.cleanName).filter(Boolean));
    const linked = names.filter((n) => draft.links.some((l) => l.includes(n)));
    const setOut = (s) => { draft.excluded = [...s].join('\n'); $('excluded').value = draft.excluded; };
    put(box, el('span', {}, t('picked', { n: names.length })),
      names.length > 1 ? button(t('same'), act(() => draft.links.push(names))) : null,
      linked.length ? button(t('unlink'), act(() => { draft.links = draft.links.map((l) => l.filter((n) => !ticks.has(n))).filter((l) => l.length > 1); })) : '',
      names.some((n) => !out.has(n)) ? button(t('exclude'), act(() => { names.forEach((n) => out.add(n)); setOut(out); })) : '',
      names.some((n) => out.has(n)) ? button(t('back'), act(() => { names.forEach((n) => out.delete(n)); setOut(out); })) : '');
  }

  function hints() {
    const known = (g) => draft.apart.some((x) => g.every((n) => x.includes(n)));
    const persons = new Map(view.accounts.map((a) => [a.user, a.person]));
    const groups = F.similarNames(view.accounts.filter((a) => a.status !== 'excluded').map((a) => a.user))
      .filter((g) => !known(g) && new Set(g.map((n) => persons.get(n))).size > 1);
    put($('similar'), ...groups.slice(0, 5).map((g) => el('div', { className: 'similar' },
      el('p', {}, t('similar')), el('p', { className: 'names' }, g.map((n) => '@' + n).join(', ')),
      el('div', { className: 'row' }, button(t('same'), () => { draft.links.push(g); refresh(); }), button(t('different'), () => { draft.apart.push(g); refresh(); })))));
  }

  function warnings() {
    const list = [];
    const places = draft.winners + draft.reserves;
    if (view.totals.comments) {
      if (!view.totals.entrants) list.push(t('errors.empty'));
      else for (const g of view.groups) {
        if (!g.entrants.length) list.push(t('errors.zero', { g: g.name }));
        else if (g.name && g.entrants.length < places) list.push(t('errors.short', { g: g.name, n: g.entrants.length }));
      }
    }
    say(list);
  }
  function say(list) {
    $('warnings').hidden = !list.length;
    put($('warnings'), ...list.map((x) => el('li', {}, x)));
  }

  function refresh() {
    work();
    save();
    const busy = Boolean(draw || record);
    $('edit').hidden = busy;
    $('locked').hidden = !draw;
    $('result').hidden = !record;
    $('sample-note').hidden = !draft.sample;
    $('undo').hidden = !cleared;
    $('clear').hidden = !draft.list;
    $('when').hidden = draft.source !== 'drand';
    $('go').textContent = t(draft.source === 'drand' ? 'lock' : 'go');
    const bad = parsed.problems;
    $('unread').hidden = !bad.length;
    put($('unread'), el('p', {}, plural('unread', bad.length)), ...bad.slice(0, 5).map((p) => el('p', {}, t('unreadLine', { l: p.line, t: p.text.slice(0, 80) }))), bad.length > 5 ? '…' : '');
    if (!busy) { hints(); people(); warnings(); }
    if (draw) showLocked();
    if (record) showResult();
    ticket();
  }

  // ---------------------------------------------------------------- locking and drawing
  function start() {
    const { winners, reserves } = draft;
    if (!Number.isInteger(winners) || winners < 1 || winners > 1000 || !Number.isInteger(reserves) || reserves < 0 || reserves > 1000) return say([t('errors.numbers')]);
    if (!view.totals.entrants) return say([t('errors.empty')]);
    const source = { type: 'device' };
    if (draft.source === 'drand') {
      const at = new Date($('time').value);
      if (!(at.getTime() > Date.now() + 60000)) return say([t('errors.time')]);
      Object.assign(source, { type: 'drand', chain: F.DRAND.chain, round: F.roundAt(at) });
      source.time = F.roundTime(source.round).toISOString();
    }
    let locked;
    try {
      locked = F.makeDraw({
        title: draft.title, groups: view.groups, winners, reserves, source,
        notes: { comments: view.totals.comments, accounts: view.totals.accounts, minFriends: draft.friends || 0 },
      });
    } catch (e) { return say([t('errors.other')]); }
    if (source.type === 'device') finish(locked, F.deviceRandom());
    else { draw = locked; refresh(); }
    $('ticket').scrollIntoView({ block: 'start' });
  }

  function finish(locked, random) {
    // The same people drawn again is the same list, whatever the source or the title.
    const same = F.sha256(JSON.stringify(locked.groups));
    counts[same] = (counts[same] || 0) + 1;
    record = Object.assign(F.finishDraw(locked, random), { attempt: counts[same] });
    draw = null;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    refresh();
    if (calm) return;
    // Names roll by for two seconds. The winner is already decided and saved.
    const all = locked.groups.flatMap((g) => g.entrants);
    const end = Date.now() + 2000;
    $('result').hidden = true;
    $('ticket').setAttribute('aria-busy', 'true');
    rolling = setInterval(() => {
      if (Date.now() < end) { $('t-label').textContent = t('ticketWinner'); $('t-small').textContent = ''; $('t-big').classList.add('long'); $('t-big').textContent = '@' + all[Math.floor(Math.random() * all.length)]; return; }
      clearInterval(rolling); rolling = null;
      $('ticket').removeAttribute('aria-busy');
      $('result').hidden = !record;
      ticket();
    }, 80);
  }

  let clock = null;
  function showLocked() {
    const d = draw, round = d.source.round, at = F.roundTime(round);
    const text = t('announce', { t: d.title || t('unnamed'), n: size(d), h: d.fingerprint, r: round, d: when(at) });
    const time = el('p', { className: 'clock' });
    const message = el('p', { className: 'bad' });
    const answer = el('textarea', { id: 'answer', rows: 4, spellcheck: false });
    const byHand = el('div', { hidden: true },
      el('p', {}, t('netFail')), el('p', {}, el('a', { href: F.roundUrl(round), target: '_blank', rel: 'noopener noreferrer' }, t('numberLink', { r: round }))),
      el('label', { htmlFor: 'answer' }, t('numberLabel')), answer,
      el('div', { className: 'row' }, button(t('useNumber'), () => use(answer.value.trim()), 'solid')));
    const get = button(t('getNumber'), async () => {
      get.disabled = true; get.textContent = t('getting'); message.textContent = '';
      const mine = draw;
      let got = null;
      try { got = await fetchRound(round); } catch (e) { /* shown below */ }
      if (draw !== mine) return;
      get.disabled = false; get.textContent = t('getNumber');
      if (got) use(got); else byHand.hidden = false;
    }, 'solid big');
    function use(answered) {
      try { finish(draw, F.readRound(answered, round)); } catch (e) { message.textContent = e.message === 'round' ? t('badRound', { r: round }) : t('badAnswer'); }
    }
    const tick = () => {
      const left = Math.ceil((at - Date.now()) / 1000) + 2; // the number needs a moment to spread
      get.hidden = left > 0; time.hidden = left <= 0;
      const p = (n) => String(n).padStart(2, '0');
      const days = Math.floor(left / 86400);
      time.textContent = t('wait', { t: (days > 0 ? days + ' d '.replace('d', lang === 'ru' ? 'д' : 'd') : '') + `${p(Math.floor(left / 3600) % 24)}:${p(Math.floor(left / 60) % 60)}:${p(left % 60)}` });
      if (left <= 0) clearInterval(clock);
    };
    clearInterval(clock);
    clock = setInterval(tick, 1000);
    tick();
    put($('locked'), el('h2', {}, t('lockedTitle')), el('p', { className: 'lead' }, t('lockedHint')),
      el('div', { className: 'panel' }, el('pre', { style: 'margin:0' }, text)), el('div', { className: 'row' }, copyButton(t('copyText'), text)),
      time, get, byHand, message,
      el('div', { className: 'row' }, button(t('unlock'), () => { draw = null; clearInterval(clock); refresh(); })), el('p', { className: 'hint' }, t('unlockHint')));
  }

  async function fetchRound(round) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 10000);
    try {
      const r = await fetch(F.roundUrl(round), { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
      if (!r.ok) throw new Error('http');
      const answer = await r.json();
      F.readRound(answer, round);
      return answer;
    } finally { clearTimeout(timer); }
  }

  function showResult() {
    const r = record;
    const total = new Map(r.groups.map((g) => [g.name, g.entrants.length]));
    const source = r.source.type === 'drand' ? t('fromDrand', { r: r.source.round }) : t('fromDevice');
    const lines = r.result.flatMap((g) => [
      ...g.winners.map((p) => t('sayWinner', { g: inGroup(g.group), u: p.user, n: p.number, t: total.get(g.group) })),
      ...g.reserves.map((p) => t('sayReserve', { g: inGroup(g.group), u: p.user }))]);
    const text = t('say', { t: r.title || t('unnamed'), w: lines.join('\n'), n: size(r), h: r.fingerprint, s: source, d: when(r.drawnAt), a: r.attempt > 1 ? t('sayAttempt', { n: r.attempt }) : '' });
    const json = JSON.stringify(r, null, 1);
    const row = (g, p, k) => el('li', { className: k === 'reserve' ? 'res' : '' }, el('b', {}, '@' + p.user), el('small', {}, `${t(k)}${inGroup(g.group)}, ${t('place', { n: p.number, t: total.get(g.group) })}`));
    let download = null;
    if (window.self === window.top) { // frames usually forbid downloads, there the copy button does the job
      download = button(t('saveRecord'), () => {
        const a = el('a', { href: URL.createObjectURL(new Blob([json], { type: 'application/json' })), download: `fair-giveaway-${r.fingerprint.slice(0, 8)}.json` });
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      });
    }
    put($('result'), el('h2', {}, t('result')),
      el('ul', { className: 'places' }, r.result.map((g) => [...g.winners.map((p) => row(g, p, 'winner')), ...g.reserves.map((p) => row(g, p, 'reserve'))])),
      el('p', {}, t('followers')),
      r.attempt > 1 ? el('p', { className: 'bad' }, t('attempt', { n: r.attempt })) : null,
      el('div', { className: 'panel' }, el('pre', { style: 'margin:0' }, text)),
      el('div', { className: 'row' }, copyButton(t('copyResult'), text, 'solid'), copyButton(t('copyRecord'), json), download),
      el('p', { className: 'hint' }, t('recordHint')),
      el('details', {}, el('summary', {}, t('recordShow')), el('pre', {}, el('code', {}, json))),
      el('div', { className: 'row' }, button(t('again'), () => { record = null; refresh(); })));
  }

  // ---------------------------------------------------------------- checking a record
  function check() {
    const v = F.verifyRecord($('record').value.trim());
    const box = $('verdict');
    if (v.reason) return put(box, el('p', { className: 'verdict no' }, t('cantRead')));
    const r = v.record;
    const head = el('p', { className: 'verdict' });
    const items = el('ul', { className: 'checks' });
    const line = (c) => items.append(el('li', { className: c.ok ? '' : 'no' }, TEXTS[lang].checks[c.name][c.ok ? 0 : 1]));
    const mark = (ok) => { head.textContent = t(ok ? 'good' : 'bad'); head.className = 'verdict ' + (ok ? 'good' : 'no'); };
    v.checks.forEach(line);
    mark(v.ok);
    const names = v.result.map((g) => (g.group ? g.group + ': ' : '') + g.winners.map((p) => '@' + p.user).join(', ')).join('; ');
    const more = el('div', {});
    if (r.source.type === 'drand') {
      const by = el('p', {}, t('numberCheck') + ': ', el('a', { href: F.roundUrl(r.source.round), target: '_blank', rel: 'noopener noreferrer' }, t('numberLink', { r: r.source.round })), el('br'), el('code', {}, r.random));
      more.append(by);
      fetchRound(r.source.round).then((a) => {
        const ok = F.readRound(a, r.source.round) === r.random;
        line({ name: 'number', ok });
        if (!ok) mark(false);
        by.remove();
      }).catch(() => { /* no network: the link stays */ });
    } else more.append(el('p', {}, t('deviceCheck')));
    put(box, head, items, el('p', {}, t('expected', { w: names })), more, el('p', {}, t('compare')), el('code', {}, v.fingerprint));
  }

  // ---------------------------------------------------------------- events
  const edited = (keys) => { delete draft.sample; if (keys) cleared = null; };
  let later;
  FIELDS.forEach((k) => $(k).addEventListener('input', () => {
    draft[k] = $(k).value; edited(k === 'list');
    clearTimeout(later); later = setTimeout(refresh, k === 'title' ? 400 : 200);
  }));
  NUMBERS.forEach((k) => $(k).addEventListener('input', () => { draft[k] = $(k).value === '' ? (k === 'winners' ? NaN : 0) : Number($(k).value); edited(); refresh(); }));
  for (const s of ['drand', 'device']) $('s-' + s).addEventListener('change', () => { draft.source = s; if (s === 'drand') soon(); refresh(); });
  $('time').addEventListener('change', () => { draft.time = $('time').value; save(); });
  $('search').addEventListener('input', () => { query = $('search').value; shown = PAGE; people(); });
  $('more').onclick = () => { shown += PAGE; people(); };
  $('go').onclick = () => { clearTimeout(later); work(); start(); };
  function wipe() {
    cleared = draft; draft = Object.assign(blank(), draft.sample ? {} : { groups: draft.groups, excluded: draft.excluded, friends: draft.friends, winners: draft.winners, reserves: draft.reserves, title: draft.title, source: draft.source, time: draft.time });
    soon(); ticks.clear(); putFields(); refresh(); $('list').focus();
  }
  $('own').onclick = $('clear').onclick = wipe;
  $('undo').onclick = () => { draft = cleared; cleared = null; putFields(); refresh(); };
  $('file').addEventListener('change', async () => {
    const f = $('file').files[0];
    if (!f) return;
    let text = null;
    if (f.size < 2e7 && !/\.(xlsx?|numbers|ods|pdf)$/i.test(f.name)) {
      const bytes = await f.arrayBuffer();
      const head = new Uint8Array(bytes.slice(0, 2));
      const utf16 = head[0] === 255 && head[1] === 254;
      try { text = new TextDecoder(utf16 ? 'utf-16le' : 'utf-8', { fatal: true }).decode(bytes); } catch (e) { text = new TextDecoder('windows-1251').decode(bytes); } // Excel's "CSV" in Russian Windows
      if (text.includes('\u0000')) text = null;
    }
    $('file').value = '';
    $('file-bad').hidden = text !== null;
    if (text === null) return;
    draft.list = text; if (draft.sample) Object.assign(draft, { groups: '', excluded: '', title: '' });
    edited(true); draft.links = []; draft.apart = []; draft.placed = {}; putFields(); refresh();
  });
  $('lang').onclick = () => {
    lang = lang === 'ru' ? 'en' : 'ru';
    if (draft.sample) { draft = sample(lang); soon(); putFields(); }
    words(); refresh(); if ($('verdict').childNodes.length) check();
  };
  const tab = (checking) => {
    $('view-draw').hidden = checking; $('view-check').hidden = !checking;
    $('ticket').hidden = checking;
    $('tab-draw').setAttribute('aria-pressed', !checking); $('tab-check').setAttribute('aria-pressed', checking);
  };
  $('tab-draw').onclick = () => tab(false);
  $('tab-check').onclick = () => tab(true);
  $('check-go').onclick = check;

  /** A set time that has already passed is moved to ten minutes from now. */
  function soon() {
    if (new Date(draft.time).getTime() > Date.now() + 60000) return;
    draft.time = localInput(new Date(Date.now() + 10 * 60000));
    $('time').value = draft.time;
  }
  soon();
  putFields();
  words();
  refresh();
})();
