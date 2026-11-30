'use strict';
// Agreement settings. Everything on the page is drawn from this block.
const CONFIG = Object.freeze({ start: '2026-08-10', end: '2030-08-10', base: 10994, allowance: 40000, storageKey: 'grandland-mileage-v2', legacyKey: 'grandland-mileage-v1', exportName: 'grandland-mileage.csv', model: 'VAUXHALL / 2025' });

const START = CONFIG.start, END = CONFIG.end, BASE = CONFIG.base, ALLOWANCE = CONFIG.allowance;
const LIMIT = BASE + ALLOWANCE, DAY = 86400000, MAX_MILES = 9999999;
const MAX_ENTRIES = 400, MAX_RAW = 24000, STALE_DAYS = 30, GAUGE_SPAN = 2000;

// Require a real, four-digit ISO calendar date; Date.parse alone normalises invalid dates.
function validDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const time = Date.parse(s + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === s;
}
const stamp = s => Date.parse(s + 'T00:00:00Z');
const TOTAL = (stamp(END) - stamp(START)) / DAY;
const clamp = (v, a, b) => Math.max(a, Math.min(v, b));
const isoDay = time => new Date(time).toISOString().slice(0, 10);

function targetAt(date) {
  const elapsed = clamp((stamp(date) - stamp(START)) / DAY, 0, TOTAL);
  return { elapsed, earned: ALLOWANCE * elapsed / TOTAL, target: BASE + ALLOWANCE * elapsed / TOTAL };
}
function londonToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

// A reading is exactly {miles, date}: a bounded whole number and a real date inside the agreement so far.
function validEntry(e, today) {
  return e !== null && typeof e === 'object' && !Array.isArray(e) &&
    Object.keys(e).length === 2 && Object.hasOwn(e, 'miles') && Object.hasOwn(e, 'date') &&
    Number.isSafeInteger(e.miles) && e.miles >= BASE && e.miles <= MAX_MILES &&
    validDate(e.date) && e.date >= START && e.date <= today;
}
// localStorage is untrusted and shared with other pages on this origin.
// Bound the parsing work, copy only validated fields and never merge stored objects.
function decodeLog(raw, today) {
  if (typeof raw !== 'string' || raw.length > MAX_RAW) return [];
  let value;
  try { value = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(value) || value.length > MAX_ENTRIES) return [];
  const byDate = new Map();
  for (const e of value) if (validEntry(e, today)) byDate.set(e.date, e.miles);
  const log = [...byDate].map(([date, miles]) => ({ date, miles })).sort((a, b) => a.date < b.date ? -1 : 1);
  // An odometer never runs backwards. Drop any reading lower than the one before it.
  const clean = [];
  for (const e of log) if (!clean.length || e.miles >= clean[clean.length - 1].miles) clean.push(e);
  return clean;
}
// The first version of this page stored one reading as a single object.
function decodeLegacy(raw, today) {
  if (typeof raw !== 'string' || raw.length > 256) return [];
  try { const value = JSON.parse(raw); return validEntry(value, today) ? [{ date: value.date, miles: value.miles }] : []; }
  catch { return []; }
}
// Add or replace the reading for a date. Returns {log} or {error, clash}.
function insertEntry(log, entry, today) {
  if (!validEntry(entry, today)) return { error: 'invalid' };
  const rest = log.filter(e => e.date !== entry.date);
  if (rest.length >= MAX_ENTRIES) return { error: 'full' };
  const before = rest.filter(e => e.date < entry.date).pop();
  const after = rest.find(e => e.date > entry.date);
  if (before && entry.miles < before.miles) return { error: 'low', clash: before };
  if (after && entry.miles > after.miles) return { error: 'high', clash: after };
  return { log: [...rest, { date: entry.date, miles: entry.miles }].sort((a, b) => a.date < b.date ? -1 : 1) };
}
function summarise(log, today) {
  const now = targetAt(today), latest = log.length ? log[log.length - 1] : null;
  const daysLeft = Math.max(0, (stamp(END) - Math.max(stamp(today), stamp(START))) / DAY);
  const out = {
    target: now.target, elapsed: now.elapsed, timeLeft: 1 - now.elapsed / TOTAL, daysLeft, latest,
    phase: today < START ? 'before' : today >= END ? 'after' : 'active',
    diff: null, left: null, milesLeft: null, projection: null, rate: null, limitDate: null, stale: false,
    budget: daysLeft > 0 ? (LIMIT - now.target) / daysLeft : null
  };
  if (!latest) return out;
  const driven = (stamp(latest.date) - stamp(START)) / DAY;
  out.diff = latest.miles - targetAt(latest.date).target;
  out.left = LIMIT - latest.miles;
  out.milesLeft = clamp(out.left / ALLOWANCE, 0, 1);
  out.stale = (stamp(today) - stamp(latest.date)) / DAY > STALE_DAYS && today < END;
  out.budget = daysLeft > 0 ? Math.max(0, out.left) / daysLeft : null;
  if (driven > 0) {
    out.rate = (latest.miles - BASE) / driven;
    out.projection = latest.date >= END ? latest.miles : BASE + out.rate * TOTAL;
    if (out.rate > 0 && out.projection > LIMIT + 0.5 && out.left > 0) {
      out.limitDate = isoDay(stamp(latest.date) + Math.floor(out.left / out.rate) * DAY);
    }
  }
  return out;
}
function toCsv(log) {
  return 'date,odometer_miles,target_miles,difference_miles\n' + log.map(e => {
    const t = Math.round(targetAt(e.date).target);
    return [e.date, e.miles, t, e.miles - t].join(',');
  }).join('\n') + '\n';
}

// ---- UI ----
const $ = id => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const number = n => Math.round(n).toLocaleString('en-GB');
const dateFormat = options => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options });
const longDate = s => dateFormat({ day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(stamp(s)));
const shortDate = s => dateFormat({ day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(stamp(s)));
const monthYear = s => dateFormat({ month: 'short', year: '2-digit' }).format(new Date(stamp(s)));
const el = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text !== undefined) n.textContent = text; return n; };
const svg = (tag, attrs) => { const n = document.createElementNS(SVG, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };
const positionText = diff => Math.abs(diff) < 0.5 ? 'on target' : number(Math.abs(diff)) + (diff > 0 ? ' over' : ' under');

let log = [], today = londonToday(), clearArmed = 0;

function showError(message) { $('error').textContent = message; }
function persist() {
  try { localStorage.setItem(CONFIG.storageKey, JSON.stringify(log)); return true; }
  catch { showError('Browser storage is unavailable. Readings will last for this visit only.'); return false; }
}
try {
  const raw = localStorage.getItem(CONFIG.storageKey);
  if (raw !== null) log = decodeLog(raw, today);
  else if (CONFIG.legacyKey) { log = decodeLegacy(localStorage.getItem(CONFIG.legacyKey), today); if (log.length) persist(); }
} catch { showError('Browser storage is unavailable. Readings will last for this visit only.'); }

// Gauge geometry. Angles run clockwise from twelve o'clock on a 240 unit dial.
function polar(r, degrees) { const a = degrees * Math.PI / 180; return [120 + r * Math.sin(a), 120 - r * Math.cos(a)]; }
function arc(r, from, to) {
  const [x0, y0] = polar(r, from), [x1, y1] = polar(r, to);
  return 'M' + x0.toFixed(2) + ' ' + y0.toFixed(2) + 'A' + r + ' ' + r + ' 0 ' + (Math.abs(to - from) > 180 ? 1 : 0) + ' ' + (to > from ? 1 : 0) + ' ' + x1.toFixed(2) + ' ' + y1.toFixed(2);
}
function tick(r0, r1, degrees) { const [x0, y0] = polar(r0, degrees), [x1, y1] = polar(r1, degrees); return 'M' + x0.toFixed(2) + ' ' + y0.toFixed(2) + 'L' + x1.toFixed(2) + ' ' + y1.toFixed(2); }
const ZONE = 18, SWEEP = 125, TOP = [-72, 72], LOW = [252, 108];
function drawGauges() {
  $('arcUnder').setAttribute('d', arc(104, -SWEEP, -ZONE));
  $('arcOn').setAttribute('d', arc(104, -ZONE, ZONE));
  $('arcOver').setAttribute('d', arc(104, ZONE, SWEEP));
  $('needle').setAttribute('d', tick(92, 114, 0));
  $('needleRing').setAttribute('d', tick(92, 114, 0));
  for (const [id, span] of [['time', TOP], ['miles', LOW]]) {
    $(id + 'Track').setAttribute('d', arc(104, span[0], span[1]));
    $(id + 'Low').setAttribute('d', arc(104, span[0], span[0] + (span[1] - span[0]) * 0.12));
    $(id + 'Fill').setAttribute('d', arc(104, span[0], span[1]));
    $(id + 'Ticks').setAttribute('d', [0, 0.25, 0.5, 0.75, 1].map(f => tick(93, 98, span[0] + (span[1] - span[0]) * f)).join(''));
  }
}
function setFill(id, fraction) {
  const shown = fraction !== null && fraction > 0.004;
  $(id).setAttribute('visibility', shown ? 'visible' : 'hidden');
  if (shown) $(id).setAttribute('stroke-dasharray', (fraction * 100).toFixed(2) + ' 200');
}

function renderCluster(s) {
  $('todayLabel').textContent = longDate(today);
  $('phase').textContent = s.phase === 'before' ? 'Agreement not started' : s.phase === 'after' ? 'Agreement complete' : 'Agreement active';
  $('gear').textContent = s.phase === 'active' ? 'D' : 'P';
  $('targetLabel').textContent = s.phase === 'before' ? 'start mi' : s.phase === 'after' ? 'limit mi' : 'target mi';
  $('target').textContent = number(s.target);
  $('target').classList.toggle('long', number(s.target).length > 6);
  $('days').textContent = number(s.daysLeft);
  $('budget').textContent = s.budget === null ? '---' : s.budget.toFixed(1);
  $('budgetNote').textContent = s.latest ? 'Keeps you inside the limit' : 'Steady pace for the agreement';

  // Left dial: where the last reading sits against the target for its date.
  const hasDiff = s.diff !== null;
  for (const id of ['needle', 'needleRing']) {
    $(id).setAttribute('visibility', hasDiff ? 'visible' : 'hidden');
    if (hasDiff) $(id).setAttribute('transform', 'rotate(' + (clamp(s.diff / GAUGE_SPAN, -1, 1) * SWEEP).toFixed(1) + ' 120 120)');
  }
  $('diffValue').textContent = !hasDiff ? '---' : Math.abs(s.diff) < 0.5 ? '0' : number(Math.abs(s.diff));
  $('diffCaption').textContent = !hasDiff ? 'ADD A READING' : Math.abs(s.diff) < 0.5 ? 'ON TARGET' : s.diff > 0 ? 'MI OVER TARGET' : 'MI UNDER TARGET';

  // Right dial: time left on top, allowance left below. Both drain towards zero.
  setFill('timeFill', s.timeLeft);
  setFill('milesFill', s.milesLeft);
  $('timeValue').textContent = Math.round(s.timeLeft * 100) + '%';
  $('milesValue').textContent = s.milesLeft === null ? '---' : Math.round(s.milesLeft * 100) + '%';

  $('odo').textContent = s.latest ? number(s.latest.miles) : '---';
  $('odoNote').textContent = s.latest ? 'Read ' + shortDate(s.latest.date) : 'No reading yet';
  $('left').textContent = s.left === null ? '---' : s.left >= 0 ? number(s.left) : number(-s.left);
  $('leftNote').textContent = s.left !== null && s.left < 0 ? 'Over the limit' : 'Allowance left';
  $('lampOver').hidden = !(hasDiff && s.diff >= 0.5);
  $('lampDue').hidden = !(s.phase === 'active' && (!s.latest || s.stale));
  $('summary').textContent = 'Target odometer today ' + number(s.target) + ' miles. ' +
    (s.latest ? 'Last reading ' + number(s.latest.miles) + ' miles, ' + positionText(s.diff) + (Math.abs(s.diff) < 0.5 ? '.' : ' target.') : 'No reading saved.');
}

function renderStatus(s) {
  const box = $('status');
  if (!s.latest) {
    box.className = 'status';
    box.replaceChildren(el('div', '', 'Add your odometer reading to see your position.'));
    $('projection').textContent = '---'; $('projectionNote').textContent = 'Projected final odometer';
    $('pace').textContent = '---';
    return;
  }
  box.className = 'status' + (s.diff >= 0.5 ? ' warn' : '');
  const title = el('div', '', Math.abs(s.diff) < 0.5 ? 'On your mileage target' : number(Math.abs(s.diff)) + ' miles ' + (s.diff > 0 ? 'above' : 'below') + ' your target');
  let note = number(s.latest.miles) + ' mi recorded ' + longDate(s.latest.date) + ', compared with the target for that day.';
  if (s.stale) note += ' That reading is over ' + STALE_DAYS + ' days old.';
  if (s.limitDate) note += ' At your average pace you reach the limit around ' + longDate(s.limitDate) + '.';
  box.replaceChildren(title, el('small', '', note));
  $('projection').textContent = s.projection === null ? '---' : number(s.projection);
  $('projectionNote').textContent = s.projection === null ? 'Projected final odometer'
    : Math.abs(s.projection - LIMIT) < 0.5 ? 'Projected final odometer, on the limit'
    : 'Projected final odometer, ' + number(Math.abs(s.projection - LIMIT)) + (s.projection > LIMIT ? ' over' : ' under') + ' the limit';
  $('pace').textContent = s.rate === null ? '---' : s.rate.toFixed(1);
}

function renderHistory() {
  const body = $('historyRows');
  $('historyEmpty').hidden = log.length > 0;
  $('historyTable').hidden = log.length === 0;
  $('historyCount').textContent = log.length === 1 ? '1 reading' : log.length + ' readings';
  body.replaceChildren(...[...log].reverse().map(e => {
    const row = el('tr'), diff = e.miles - targetAt(e.date).target;
    const remove = el('button', 'text-button', 'Remove');
    remove.type = 'button';
    remove.setAttribute('aria-label', 'Remove the reading for ' + longDate(e.date));
    remove.addEventListener('click', () => { log = log.filter(x => x.date !== e.date); persist(); renderAll(); });
    const cell = el('td'); cell.append(remove);
    row.append(el('td', '', shortDate(e.date)), el('td', 'num', number(e.miles)), el('td', 'num' + (diff >= 0.5 ? ' over' : ''), positionText(diff)), cell);
    return row;
  }));
}

// Journey chart: the plan as a neutral reference line, readings as the one coloured series.
let chartState = null, chartView = 'term';
function renderChart(s) {
  const host = $('chart'), width = Math.max(280, Math.floor(host.clientWidth)), narrow = width < 520;
  const height = narrow ? 230 : 280, m = { top: 18, right: narrow ? 14 : 22, bottom: 28, left: narrow ? 44 : 54 };
  const t0 = stamp(START), latestT = s.latest ? stamp(s.latest.date) : t0;
  // "So far" ends a little after the latest of today and the last reading.
  const reach = Math.max(clamp(stamp(today), t0, stamp(END)), latestT);
  const t1 = chartView === 'recent' ? Math.min(stamp(END), t0 + Math.max(90 * DAY, (reach - t0) * 1.35)) : stamp(END);
  const planEnd = targetAt(isoDay(t1)).target;
  const projecting = s.latest !== null && s.projection !== null && latestT < t1;
  const projectedEnd = projecting ? s.latest.miles + s.rate * (t1 - latestT) / DAY : 0;
  const peak = Math.max(planEnd, projectedEnd, s.latest ? s.latest.miles : 0);
  const step = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 250000, 1000000, 5000000].find(v => (peak - BASE) / v <= 5) || 5000000;
  const y0 = Math.floor(BASE / step) * step, y1 = Math.max(y0 + step, Math.ceil(peak / step) * step);
  const x = time => m.left + (time - t0) / (t1 - t0) * (width - m.left - m.right);
  const y = miles => height - m.bottom - (miles - y0) / (y1 - y0) * (height - m.top - m.bottom);
  const root = svg('svg', { viewBox: '0 0 ' + width + ' ' + height, width, height, role: 'img', 'aria-label': 'Odometer readings against the plan. The same figures are listed under Your readings.' });
  const label = (text, px, py, anchor, cls) => { const t = svg('text', { x: px, y: py, 'text-anchor': anchor || 'start', class: cls || 'axis' }); t.textContent = text; return t; };

  for (let v = y0; v <= y1; v += step) {
    root.append(svg('line', { x1: m.left, x2: width - m.right, y1: y(v), y2: y(v), class: 'grid' }), label(v >= 1000 ? (v / 1000) + 'k' : String(v), m.left - 8, y(v) + 4, 'end'));
  }
  const months = (t1 - t0) / DAY / 30.44, every = [1, 2, 3, 6, 12, 24].find(k => months / k <= (narrow ? 4 : 6)) || 24;
  for (let i = 0; ; i += every) {
    const d = new Date(t0); d.setUTCMonth(d.getUTCMonth() + i);
    const time = d.getTime();
    if (time > t1) break;
    const at = x(time);
    root.append(svg('line', { x1: at, x2: at, y1: height - m.bottom, y2: height - m.bottom + 5, class: 'grid' }),
      label(monthYear(isoDay(time)), at, height - 8, i === 0 ? 'start' : at > width - m.right - 24 ? 'end' : 'middle'));
  }
  // Limit and plan are reference lines, drawn in neutral ink.
  if (LIMIT <= y1) root.append(svg('line', { x1: m.left, x2: width - m.right, y1: y(LIMIT), y2: y(LIMIT), class: 'limit' }), label('Limit ' + number(LIMIT), m.left + 6, y(LIMIT) - 7, 'start', 'note'));
  root.append(svg('line', { x1: x(t0), y1: y(BASE), x2: x(t1), y2: y(planEnd), class: 'plan' }));
  if (today > START && stamp(today) < t1) {
    const at = x(stamp(today)), flip = at > width - m.right - 50;
    root.append(svg('line', { x1: at, x2: at, y1: m.top, y2: height - m.bottom, class: 'today' }), label('Today', at + (flip ? -5 : 5), m.top + 10, flip ? 'end' : 'start', 'note'));
  }
  if (log.length) {
    const points = [{ date: START, miles: BASE }, ...log.filter(e => e.date > START)].filter(p => stamp(p.date) <= t1);
    if (projecting) root.append(svg('line', { x1: x(latestT), y1: y(s.latest.miles), x2: x(t1), y2: y(projectedEnd), class: 'projected' }));
    root.append(svg('polyline', { points: points.map(p => x(stamp(p.date)).toFixed(1) + ',' + y(p.miles).toFixed(1)).join(' '), class: 'actual' }));
    const r = log.length > 40 ? 2.5 : 4;
    for (const e of log) if (stamp(e.date) <= t1) root.append(svg('circle', { cx: x(stamp(e.date)), cy: y(e.miles), r, class: 'dot' }));
  }
  const cross = svg('line', { y1: m.top, y2: height - m.bottom, class: 'cross', visibility: 'hidden' });
  const ring = svg('circle', { r: 6, class: 'focus', visibility: 'hidden' });
  root.append(cross, ring);
  host.replaceChildren(root);
  chartState = { x, y, m, width, height, cross, ring, t0, t1 };
  $('legendProjected').hidden = !projecting;
  $('legendActual').hidden = !log.length;
}
function chartHover(event) {
  if (!chartState) return;
  const c = chartState, box = $('chart').getBoundingClientRect(), tip = $('tip');
  const px = clamp(event.clientX - box.left, c.m.left, c.width - c.m.right);
  const time = c.t0 + (px - c.m.left) / (c.width - c.m.left - c.m.right) * (c.t1 - c.t0);
  // Snap to the nearest reading when the pointer is close to one.
  let near = null;
  for (const e of log) { if (stamp(e.date) > c.t1) continue; const gap = Math.abs(c.x(stamp(e.date)) - px); if (gap < 14 && (!near || gap < near.gap)) near = { e, gap }; }
  const date = near ? near.e.date : isoDay(Math.round(time / DAY) * DAY), at = c.x(stamp(date));
  c.cross.setAttribute('x1', at); c.cross.setAttribute('x2', at); c.cross.setAttribute('visibility', 'visible');
  c.ring.setAttribute('visibility', near ? 'visible' : 'hidden');
  if (near) { c.ring.setAttribute('cx', at); c.ring.setAttribute('cy', c.y(near.e.miles)); }
  const rows = [el('div', 'tip-date', longDate(date))];
  const line = (cls, value, name) => { const row = el('div', 'tip-row'); row.append(el('i', cls), el('b', '', value), el('span', '', name)); return row; };
  rows.push(line('key-plan', number(targetAt(date).target) + ' mi', 'Plan'));
  if (near) rows.push(line('key-actual', number(near.e.miles) + ' mi', 'Reading, ' + positionText(near.e.miles - targetAt(date).target)));
  tip.replaceChildren(...rows);
  tip.hidden = false;
  const left = at + 14 + tip.offsetWidth > c.width ? at - 14 - tip.offsetWidth : at + 14;
  tip.style.left = Math.max(0, left) + 'px';
  tip.style.top = c.m.top + 'px';
}
function chartLeave() {
  if (!chartState) return;
  chartState.cross.setAttribute('visibility', 'hidden'); chartState.ring.setAttribute('visibility', 'hidden'); $('tip').hidden = true;
}

function renderPlanner() {
  const d = $('planDate').value;
  if (!validDate(d)) return;
  const t = targetAt(d);
  $('planTarget').textContent = number(t.target);
  $('planAllowance').textContent = number(t.earned) + ' mi of allowance';
  $('slider').value = t.elapsed;
  $('planNote').textContent = d < START ? 'Before the agreement begins the starting mileage applies.'
    : d > END ? 'After the agreement ends the limit stays at ' + number(LIMIT) + ' miles.' : 'Target for ' + longDate(d) + '.';
}

function renderStatic() {
  document.title = 'Grandland | Mileage cockpit';
  $('model').textContent = CONFIG.model;
  $('planLabel').textContent = number(ALLOWANCE) + ' mi over ' + Math.round(TOTAL / 365.25) + ' years';
  $('endNote').textContent = 'Until ' + longDate(END);
  $('reading').min = BASE; $('reading').placeholder = 'e.g. ' + (BASE + 2500);
  $('readingDate').min = START;
  $('slider').max = TOTAL;
  $('rangeStart').textContent = shortDate(START); $('rangeEnd').textContent = shortDate(END);
  $('detailStart').textContent = longDate(START); $('detailEnd').textContent = longDate(END);
  $('detailAllowance').textContent = number(ALLOWANCE) + ' miles'; $('detailBase').textContent = number(BASE) + ' miles';
  $('detailLimit').textContent = number(LIMIT) + ' miles'; $('detailPace').textContent = (ALLOWANCE / TOTAL).toFixed(2) + ' miles a day';
  $('method').textContent = 'Targets spread ' + number(ALLOWANCE) + ' miles evenly over ' + number(TOTAL) + ' days. Projections use your average since the start. Dates use UK time. Your agreement remains the source of truth.';
}
function renderAll() {
  const previous = today;
  today = londonToday();
  const s = summarise(log, today);
  $('readingDate').max = today;
  if (!$('readingDate').value || $('readingDate').value === previous) $('readingDate').value = clamp(stamp(today), stamp(START), stamp(END)) === stamp(today) ? today : '';
  renderCluster(s); renderStatus(s); renderHistory(); renderChart(s);
}

$('readingForm').addEventListener('submit', event => {
  event.preventDefault();
  today = londonToday();
  const miles = Number($('reading').value), date = $('readingDate').value;
  if (today < START) return showError('You can save a reading once the agreement starts.');
  if (!validDate(date) || date < START || date > today) return showError('Choose a date between ' + shortDate(START) + ' and today.');
  if (!$('reading').value || !Number.isSafeInteger(miles) || miles < BASE || miles > MAX_MILES) return showError('Enter a whole-mile reading of at least ' + number(BASE) + '.');
  const result = insertEntry(log, { miles, date }, today);
  if (result.error === 'low') return showError('That is lower than the ' + number(result.clash.miles) + ' recorded on ' + shortDate(result.clash.date) + '.');
  if (result.error === 'high') return showError('That is higher than the ' + number(result.clash.miles) + ' recorded on ' + shortDate(result.clash.date) + '.');
  if (result.error) return showError(result.error === 'full' ? 'The log is full. Remove an old reading first.' : 'That reading could not be saved.');
  log = result.log; showError('');
  if (persist()) $('reading').value = '';
  renderAll();
});
$('planDate').value = today;
$('planDate').addEventListener('input', renderPlanner);
$('slider').addEventListener('input', () => {
  const offset = Number($('slider').value);
  if (!Number.isInteger(offset) || offset < 0 || offset > TOTAL) return;
  $('planDate').value = isoDay(stamp(START) + offset * DAY);
  renderPlanner();
});
$('pure').addEventListener('click', () => {
  const on = document.body.classList.toggle('pure');
  $('pure').setAttribute('aria-pressed', String(on));
  $('pure').textContent = on ? 'Exit pure mode' : 'Pure mode';
  if (!on) renderAll();
});
// Clearing takes two presses rather than a browser dialog.
$('clear').addEventListener('click', () => {
  if (!log.length) return;
  if (Date.now() - clearArmed > 5000) {
    clearArmed = Date.now(); $('clear').textContent = 'Press again to clear every reading';
    setTimeout(() => { if (Date.now() - clearArmed >= 5000) $('clear').textContent = 'Clear all readings'; }, 5100);
    return;
  }
  try { localStorage.removeItem(CONFIG.storageKey); if (CONFIG.legacyKey) localStorage.removeItem(CONFIG.legacyKey); }
  catch { return showError('Unable to clear browser storage.'); }
  log = []; clearArmed = 0; $('clear').textContent = 'Clear all readings'; $('reading').value = ''; renderAll();
});
$('export').addEventListener('click', () => {
  if (!log.length) { showError('Save a mileage reading before exporting.'); $('reading').focus(); return; }
  const url = URL.createObjectURL(new Blob([toCsv(log)], { type: 'text/csv' })), a = document.createElement('a');
  a.href = url; a.download = CONFIG.exportName; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
for (const [id, view] of [['viewTerm', 'term'], ['viewRecent', 'recent']]) {
  $(id).addEventListener('click', () => {
    chartView = view;
    $('viewTerm').setAttribute('aria-pressed', String(view === 'term'));
    $('viewRecent').setAttribute('aria-pressed', String(view === 'recent'));
    chartLeave(); renderChart(summarise(log, today));
  });
}
$('chart').addEventListener('pointermove', chartHover);
$('chart').addEventListener('pointerdown', chartHover);
$('chart').addEventListener('pointerleave', chartLeave);

drawGauges(); renderStatic(); renderAll(); renderPlanner();
let resizeTimer = 0;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => renderChart(summarise(log, today)), 120); });
// Redraw only when the UK date rolls over, so an open page stays right without disturbing it.
const rollOver = () => { if (londonToday() !== today) renderAll(); };
setInterval(rollOver, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) rollOver(); });
