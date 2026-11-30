import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
const root = new URL('../', import.meta.url);
const js = readFileSync(new URL('app.js', root), 'utf8');
const html = readFileSync(new URL('index.html', root), 'utf8');
const css = readFileSync(new URL('styles.css', root), 'utf8');

// Run only the logic half of app.js. It needs no page and no storage.
const context = vm.createContext({Intl, Date});
vm.runInContext(js.slice(0, js.indexOf('// ---- UI ----')), context);
const run = (code, input) => { context.input = input; return vm.runInContext(code, context); };
const C = run('CONFIG');
const add = (iso, days) => new Date(Date.parse(iso + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
const today = add(C.start, 400), limit = C.base + C.allowance;

// Calendar dates
for (const d of ['2026-02-29', '2026-09-31', '2026-13-01', '2026-00-10', '<script>', '2026-11-12T00:00:00Z', null, {}, 42]) assert.equal(run('validDate(input)', d), false);
assert.equal(run('validDate(input)', '2028-02-29'), true);

// Targets: clamped at both ends, even spread between
const target = d => Math.round(run('targetAt(input).target', d));
assert.equal(target(add(C.start, -1)), C.base);
assert.equal(target(C.start), C.base);
assert.equal(target(C.end), limit);
assert.equal(target(add(C.end, 365)), limit);
assert.equal(run('TOTAL'), 1461);
assert.equal(target(add(C.start, 1461 / 3)), Math.round(C.base + C.allowance / 3));
const pinned = {'grandland-mileage-v2': ['2026-11-12', 13568], 'grandland-mileage2-v1': ['2026-11-30', 18120]}[C.storageKey];
assert.ok(pinned, 'unknown storage key');
assert.equal(target(pinned[0]), pinned[1]);

// Stored readings: only clean {miles, date} entries survive
const decode = raw => run('decodeLog(input[0], input[1])', [raw, today]);
const good = {miles: C.base + 3000, date: add(C.start, 100)};
assert.deepEqual(JSON.parse(JSON.stringify(decode(JSON.stringify([good])))), [good]);
for (const raw of ['{', 'null', '{}', '"text"', '42', ' '.repeat(24001), JSON.stringify(good), JSON.stringify(Array(401).fill(good)), null, undefined]) assert.equal(decode(raw).length, 0);
for (const bad of [{...good, miles: '=1+1'}, {...good, miles: -1}, {...good, miles: good.miles + 0.5}, {...good, miles: C.base - 1}, {...good, miles: 1e7},
  {...good, date: '2026-09-31'}, {...good, date: add(today, 1)}, {...good, date: add(C.start, -1)}, {...good, extra: '<img onerror=alert(1)>'}, [good.date, good.miles], null, 'x']) {
  assert.equal(decode(JSON.stringify([bad])).length, 0);
  assert.equal(decode(JSON.stringify([good, bad])).length, 1);
}
assert.equal(decode('[{"miles":' + good.miles + ',"date":"' + good.date + '","__proto__":{"polluted":true}}]').length, 0);
assert.equal({}.polluted, undefined);
// Sorted, one per date (last wins), never running backwards
const mixed = decode(JSON.stringify([{miles: C.base + 900, date: add(C.start, 30)}, {miles: C.base + 100, date: add(C.start, 10)}, {miles: C.base + 950, date: add(C.start, 30)}, {miles: C.base + 500, date: add(C.start, 40)}]));
assert.deepEqual([...mixed].map(e => e.miles), [C.base + 100, C.base + 950]);

// The single reading saved by the first version carries over where a legacy key is set
const legacy = raw => run('decodeLegacy(input[0], input[1])', [raw, today]);
assert.equal(legacy(JSON.stringify(good)).length, 1);
for (const raw of [null, '[]', '{', JSON.stringify({...good, extra: 1}), JSON.stringify({...good, miles: '1'}), ' '.repeat(257)]) assert.equal(legacy(raw).length, 0);
if (C.storageKey === 'grandland-mileage2-v1') assert.equal(C.legacyKey, null);
else assert.notEqual(C.legacyKey, C.storageKey);

// Adding readings keeps the log in date order and the odometer rising
const insert = (log, entry) => run('insertEntry(input[0], input[1], input[2])', [log, entry, today]);
let log = insert([], good).log;
assert.equal(log.length, 1);
assert.equal(insert(log, {miles: good.miles - 1, date: add(good.date, 5)}).error, 'low');
assert.equal(insert(log, {miles: good.miles + 1, date: add(good.date, -5)}).error, 'high');
assert.equal(insert(log, {miles: good.miles + 1, date: add(today, 1)}).error, 'invalid');
log = insert(log, {miles: good.miles + 50, date: good.date}).log;
assert.deepEqual([...log].map(e => e.miles), [good.miles + 50]);
log = insert(log, {miles: C.base + 10, date: add(C.start, 1)}).log;
assert.deepEqual([...log].map(e => e.date), [add(C.start, 1), good.date]);

// Summary maths
const sum = (l, t) => JSON.parse(JSON.stringify(run('summarise(input[0], input[1])', [l, t])));
const half = add(C.start, 730), s1 = sum([{miles: C.base + 22000, date: half}], half);
assert.equal(Math.round(s1.diff), Math.round(22000 - C.allowance * 730 / 1461));
assert.equal(s1.left, C.allowance - 22000);
assert.equal(Math.round(s1.projection), Math.round(C.base + 22000 / 730 * 1461));
assert.ok(s1.limitDate > half && s1.limitDate < C.end);
assert.equal(Math.round(s1.budget * 100), Math.round((C.allowance - 22000) / 731 * 100));
const s0 = sum([], C.start);
assert.equal(s0.diff, null); assert.equal(s0.left, null); assert.equal(Math.round(s0.budget * 100), Math.round(C.allowance / 1461 * 100));
assert.equal(sum([], add(C.start, -5)).phase, 'before'); assert.equal(sum([], C.end).phase, 'after');
assert.equal(sum([{miles: limit + 500, date: half}], half).milesLeft, 0);
assert.match(run('toCsv(input)', [good]), /^date,odometer_miles,target_miles,difference_miles\n\d{4}-\d{2}-\d{2},\d+,\d+,-?\d+\n$/);

// Page hardening: integrity, CSP and no unsafe sinks
for (const [file, text] of [['app.js', js], ['styles.css', css]]) {
  const hash = 'sha256-' + createHash('sha256').update(text).digest('base64');
  assert.ok(html.includes(`integrity="${hash}"`), file + ' integrity is out of date');
  if (file === 'app.js') assert.ok(html.includes(`script-src '${hash}'`), 'CSP script hash is out of date');
}
for (const directive of ["default-src 'none'", "connect-src 'none'", "form-action 'none'", "base-uri 'none'", "object-src 'none'", "script-src-attr 'none'", "style-src-attr 'none'", "font-src 'self'", "frame-src 'none'", "worker-src 'none'"]) assert.ok(html.includes(directive));
assert.ok(!/\sstyle=|\son\w+=|<style[\s>]|https?:\/\//i.test(html.replace(/http-equiv/g, '')));
assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|new Function|\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|setAttribute\('style'|import\s*\(/.test(js));
assert.ok(!/url\(\s*['"]?(https?:|\/\/|data:)/i.test(css));
new vm.Script(js);
console.log('Passed: calendar dates, target maths, stored-reading validation, legacy carry-over, log ordering, summary maths, CSP, integrity and unsafe-sink checks.');
