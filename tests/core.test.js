'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const F = require('../src/core.js');

const users = (n) => Array.from({ length: n }, (_, i) => 'demo_' + String(i).padStart(4, '0'));
const group = (n, name = '') => [{ name, entrants: users(n) }];
const seed = (i) => F.sha256('test ' + i);
const parse = (s) => F.parseList(s).comments.map((c) => [c.user, c.text]);
const status = (view) => Object.fromEntries(view.accounts.map((a) => [a.user, a.status]));

test('SHA-256 agrees with Node for every padding length and for Cyrillic', () => {
  for (let i = 0; i < 200; i++) {
    const s = 'a'.repeat(i) + 'ж'.repeat(i % 7);
    assert.equal(F.sha256(s), crypto.createHash('sha256').update(s).digest('hex'));
  }
});

test('names: @, case, invisible characters and trailing punctuation', () => {
  assert.equal(F.cleanName(' @Demo.Dana, '), 'demo.dana');
  assert.equal(F.cleanName('\u200bdemo_dana'), 'demo_dana');
  for (const bad of ['Дана', '', '@', '...', 'a b', 'x'.repeat(31), null]) assert.equal(F.cleanName(bad), null);
});

test('tags: repeats count once, e-mail addresses do not count', () => {
  assert.deepEqual(F.tagged('@demo_a @Demo_A, (@demo_b.) mail@demo.com'), ['demo_a', 'demo_b']);
  assert.deepEqual(F.tagged('@demo_a@demo_b'), ['demo_a']);
});

test('reads "name comment" lines and reports what it cannot read', () => {
  const r = F.parseList('demo_a: Алматы @demo_b\r\n\r\n@Demo_C\nПросто текст');
  assert.deepEqual(r.comments.map((c) => [c.user, c.text]), [['demo_a', 'Алматы @demo_b'], ['demo_c', '']]);
  assert.deepEqual(r.problems, [{ line: 4, text: 'Просто текст' }]);
  assert.equal(F.parseList(' \n ').format, 'empty');
});

test('reads the example CSV with quotes, commas and line breaks inside a comment', () => {
  const r = F.parseList(fs.readFileSync(path.join(__dirname, '../examples/sample-comments.csv'), 'utf8'));
  assert.equal(r.format, 'table');
  assert.equal(r.comments.length, 5);
  assert.equal(r.comments[2].text, 'Me again, "please" @demo_friend4');
  assert.equal(r.comments[1].text, 'Хочу\nвыиграть @demo_friend3');
  assert.equal(r.comments[4].group, 'Актобе');
});

test('reads other table layouts: semicolons, Russian headers, spreadsheet cells', () => {
  assert.deepEqual(parse('\ufeffНик;Город;Комментарий\ndemo_a;Алматы;@demo_b'), [['demo_a', '@demo_b']]);
  assert.deepEqual(parse('demo_a\tАлматы\t@demo_b\ndemo_c\tАктобе\t'), [['demo_a', 'Алматы @demo_b'], ['demo_c', 'Актобе']]);
  assert.deepEqual(F.parseList('username,comment\n,hello\ndemo_a,hi').problems, [{ line: 2, text: 'hello' }]);
});

test('commas in ordinary comments do not make a table', () => {
  assert.deepEqual(parse('demo_a Привет, Алматы @demo_b\ndemo_c да, участвую'), [['demo_a', 'Привет, Алматы @demo_b'], ['demo_c', 'да, участвую']]);
});

test('reads a copied comments page', () => {
  const r = F.parseList('demo_a\n2 дн.\nАлматы\n@demo_b\n3 отметки "Нравится"\nОтветить\ndemo_c\n5h\nHi @demo_d\n1 like\nReply');
  assert.equal(r.format, 'page');
  assert.deepEqual(r.comments.map((c) => [c.user, c.text]), [['demo_a', 'Алматы @demo_b'], ['demo_c', 'Hi @demo_d']]);
});

test('one person is one entrant, and tags add up over their comments', () => {
  const v = F.evaluate(F.parseList('demo_a @demo_x\nDEMO_A @demo_y\ndemo_b @demo_x @demo_x\ndemo_c @demo_c @demo_x').comments, { minFriends: 2 });
  assert.deepEqual(v.groups, [{ name: '', entrants: ['demo_a'] }]);
  assert.deepEqual(status(v), { demo_a: 'in', demo_b: 'few-friends', demo_c: 'few-friends' });
  assert.deepEqual(v.totals, { comments: 4, accounts: 3, entrants: 1 });
});

test('linked accounts get one chance, for the first that meets the rules', () => {
  const comments = F.parseList('demo_a hi\ndemo_b @demo_x\ndemo_c @demo_y\ndemo_d @demo_x').comments;
  const v = F.evaluate(comments, { minFriends: 1, links: [['demo_a', 'demo_b'], ['demo_c', 'demo_b']] });
  assert.deepEqual(v.groups[0].entrants, ['demo_b', 'demo_d']);
  assert.deepEqual(status(v), { demo_a: 'linked', demo_b: 'in', demo_c: 'linked', demo_d: 'in' });
});

test('tagging your own linked account is not tagging a friend; excluding one excludes the person', () => {
  const comments = F.parseList('demo_a @demo_b\ndemo_b @demo_a').comments;
  assert.equal(F.evaluate(comments, { minFriends: 1, links: [['demo_a', 'demo_b']] }).totals.entrants, 0);
  assert.deepEqual(status(F.evaluate(comments, { excluded: ['@demo_B'], links: [['demo_a', 'demo_b']] })), { demo_a: 'excluded', demo_b: 'excluded' });
});

test('groups: whole words, endings with *, several or none, placed by hand', () => {
  const comments = F.parseList(['demo_a из Алматы!', 'demo_b в алмате', 'demo_c Актобе или Алматы', 'demo_d @almaty_demo hi', 'demo_e Алматыда'].join('\n')).comments;
  const groups = [{ name: 'Алматы', words: ['алматы', 'almaty', 'алмате*'] }, { name: 'Актобе', words: [] }];
  assert.deepEqual(status(F.evaluate(comments, { groups })), { demo_a: 'in', demo_b: 'in', demo_c: 'many-groups', demo_d: 'no-group', demo_e: 'no-group' });
  const v = F.evaluate(comments, { groups, placed: { demo_c: 'Актобе', demo_d: 'Нет такой' } });
  assert.deepEqual(v.groups, [{ name: 'Алматы', entrants: ['demo_a', 'demo_b'] }, { name: 'Актобе', entrants: ['demo_c'] }]);
});

test('groups come from the table column when none are given, and it wins over the text', () => {
  const v = F.evaluate(F.parseList('username,comment,city\ndemo_a,люблю Актобе,Алматы\ndemo_b,,алматы\ndemo_c,,Актобе').comments, {});
  assert.deepEqual(v.groups, [{ name: 'Алматы', entrants: ['demo_a', 'demo_b'] }, { name: 'Актобе', entrants: ['demo_c'] }]);
});

test('similar names are only a hint', () => {
  assert.deepEqual(F.similarNames(['demo_dana1', 'demo.dana_2', 'demo_olga', 'ab1', 'ab2']), [['demo_dana1', 'demo.dana_2']]);
});

test('a finished draw checks out, and every kind of change is noticed', () => {
  const rec = F.finishDraw(F.makeDraw({ title: ' My  draw ', groups: group(50, 'A'), winners: 2, reserves: 1 }), seed(1));
  assert.equal(rec.title, 'My draw');
  assert.ok(F.verifyRecord(JSON.stringify(rec, null, 2)).ok);
  const change = (fn) => { const c = structuredClone(rec); fn(c); return F.verifyRecord(c); };
  assert.equal(change((c) => c.groups[0].entrants.pop()).ok, false);
  assert.equal(change((c) => { c.groups[0].entrants[0] = 'demo_000'; }).checks[0].ok, false);
  assert.equal(change((c) => { c.title = 'Other'; }).ok, false);
  assert.equal(change((c) => { c.winners = 1; }).ok, false);
  assert.equal(change((c) => { c.random = seed(2); }).checks[1].ok, false);
  assert.equal(change((c) => { c.result[0].winners[0].user = 'demo_zzzz'; }).checks[1].ok, false);
  assert.equal(change((c) => { c.result[0].reserves = []; }).ok, false);
});

test('records that are broken on purpose are refused, not crashed on', () => {
  const rec = F.finishDraw(F.makeDraw({ title: '', groups: group(3) }), seed(1));
  for (const bad of ['', '[]', 'null', '{}', '{"format":"fair-draw/1"}']) assert.equal(F.verifyRecord(bad).ok, false);
  const change = (fn) => { const c = structuredClone(rec); fn(c); return F.verifyRecord(c).ok; };
  assert.equal(change((c) => { c.groups[0].entrants = ['demo_0001', 'demo_0000']; }), false);
  assert.equal(change((c) => { c.groups[0].entrants = ['demo_a', 'demo_a']; }), false);
  assert.equal(change((c) => { c.groups[0].entrants = ['demo_a\ndemo_b']; }), false);
  assert.equal(change((c) => { c.result = [null]; }), false);
  assert.equal(change((c) => { c.result = 'x'; }), false);
  assert.equal(change((c) => { c.random = 'zz'; }), false);
});

test('nobody wins twice, and a small group gives as many places as it has people', () => {
  for (let i = 0; i < 200; i++) {
    const rec = F.finishDraw(F.makeDraw({ title: '', groups: group(5), winners: 3, reserves: 4 }), seed(i));
    const got = [...rec.result[0].winners, ...rec.result[0].reserves];
    assert.equal(got.length, 5);
    assert.equal(new Set(got.map((p) => p.user)).size, 5);
    got.forEach((p) => assert.equal(rec.groups[0].entrants[p.number - 1], p.user));
  }
});

test('chances are equal: 14 000 draws among 7 people, first winner and second place', () => {
  const draw = F.makeDraw({ title: '', groups: group(7), winners: 2 });
  for (const place of [0, 1]) {
    const hits = new Array(7).fill(0);
    for (let i = 0; i < 14000; i++) hits[F.finishDraw(draw, seed(i)).result[0].winners[place].number - 1]++;
    const chi = hits.reduce((s, h) => s + (h - 2000) ** 2 / 2000, 0);
    assert.ok(chi < 22.5, `chi-square ${chi.toFixed(1)} for 6 degrees of freedom`); // 0.1% limit
  }
});

test('empty draws and impossible numbers are refused', () => {
  assert.throws(() => F.makeDraw({ title: '', groups: [{ name: '', entrants: [] }] }));
  assert.throws(() => F.makeDraw({ title: '', groups: group(2), winners: 0 }));
  assert.throws(() => F.makeDraw({ title: '', groups: group(2), winners: 1.5 }));
  assert.throws(() => F.finishDraw(F.makeDraw({ title: '', groups: group(2) }), '12'));
});

test('device randomness has 64 hex digits and does not repeat', () => {
  const a = F.deviceRandom();
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, F.deviceRandom());
});

test('drand: rounds and times agree', () => {
  assert.equal(F.roundTime(1).getTime(), 1692803367000);
  for (const r of [1, 2, 1000, 35000000]) {
    assert.equal(F.roundAt(F.roundTime(r)), r);
    assert.equal(F.roundAt(new Date(F.roundTime(r).getTime() + 1)), r + 1);
  }
});

// Round 1000 of the real quicknet network.
const REAL = {
  round: 1000,
  randomness: 'fe290beca10872ef2fb164d2aa4442de4566183ec51c56ff3cd603d930e54fdd',
  signature: 'b44679b9a59af2ec876b1a6b1ad52ea9b1615fc3982b19576350f93447cb1125e342b73a8dd2bacbe47e4b6b63ed5e39',
};

test('drand: a real round is accepted, a wrong or altered one is not', () => {
  assert.equal(F.readRound(REAL, 1000), REAL.randomness);
  assert.equal(F.readRound(` ${JSON.stringify(REAL)}\n`, 1000), REAL.randomness);
  assert.equal(F.readRound({ round: 1000, signature: REAL.signature }, 1000), REAL.randomness);
  assert.throws(() => F.readRound(REAL, 1001), /round/);
  assert.throws(() => F.readRound({ ...REAL, randomness: seed(1) }, 1000), /answer/);
  assert.throws(() => F.readRound('hello', 1000), /answer/);
});

test('drand: the record says when the list was locked too late', () => {
  const source = { type: 'drand', chain: F.DRAND.chain, round: 1000 };
  const at = F.roundTime(1000).getTime();
  const make = (now) => F.verifyRecord(F.finishDraw(F.makeDraw({ title: '', groups: group(9), source, now: new Date(now) }), REAL.randomness));
  assert.equal(make(at - 60000).ok, true);
  assert.deepEqual(make(at + 1000).checks.map((c) => c.ok), [true, true, false]);
});

const python = ['python3', 'python'].find((p) => spawnSync(p, ['--version']).status === 0);
test('the separate Python checker gets the same winners', { skip: !python }, () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'draw-')), 'record.json');
  const run = (rec) => { fs.writeFileSync(file, JSON.stringify(rec)); return spawnSync(python, [path.join(__dirname, '../tools/verify.py'), file], { encoding: 'utf8' }); };
  for (let i = 0; i < 12; i++) {
    const groups = [{ name: 'Алматы 🎁', entrants: users(40 + i) }, { name: 'Б', entrants: ['zz_demo'] }];
    const source = i % 2 ? { type: 'drand', chain: F.DRAND.chain, round: 1000 } : { type: 'device' };
    const rec = F.finishDraw(F.makeDraw({ title: 'Қыс «2027»', groups, winners: 2, reserves: 1, source }), seed(i));
    const r = run(rec);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    rec.result[0].winners.reverse();
    assert.equal(run(rec).status, 1);
  }
});

test('both languages have the same texts, and the page uses only texts that exist', () => {
  require('../src/texts.js');
  const T = globalThis.FairTexts;
  const plural = new Set(['unread', 'comments']);
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' && !Array.isArray(v) && !plural.has(k) ? keys(v, p + k + '.') : [p + k]));
  assert.deepEqual(keys(T.ru), keys(T.en));
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  for (const m of html.matchAll(/data-t="(\w+)"/g)) assert.equal(typeof T.en[m[1]], 'string', m[1]);
  const js = fs.readFileSync(path.join(__dirname, '../src/app.js'), 'utf8');
  for (const m of js.matchAll(/\bt\('([\w.-]+)'[,)]/g)) assert.equal(typeof m[1].split('.').reduce((o, k) => o[k], T.en), 'string', m[1]);
});
