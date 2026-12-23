'use strict';
/* Everything is stored on this phone only (localStorage). Only prices are fetched. */
const KEY = 'savings-app-v1';
const OZ = 31.1034768;      // grams in a troy ounce
const BAHT_G = 15.244;      // grams in one baht-weight of gold bar
const THAI = 0.965;         // Thai standard gold purity
const $ = id => document.getElementById(id);

const blank = () => ({
  bal: { pf: 0, thai: 0, schwab: 0, wfIn: 0, wfNow: null },
  btc: [], gold: [],                      // {id, date, qty, house, sold, unit?, purity?, form?, move?}
  live: { fx: null, btc: null, gold: null, at: {} },
  own: { fx: null, btc: null, gold: null }, // gold here = baht per baht-weight, 96.5%
  opt: { price: '', prem: '' }, backup: null
});
const num = (x, d = null) => (typeof x === 'number' && isFinite(x) && x >= 0 ? x : d);
const pos = x => (num(x) > 0 ? x : null);

function clean(o) {                       // never trust stored or imported data blindly
  const s = blank(); if (!o || typeof o !== 'object') return s;
  for (const k in s.bal) s.bal[k] = num(o.bal?.[k], s.bal[k]);
  for (const k of ['btc', 'gold']) s[k] = (Array.isArray(o[k]) ? o[k] : [])
    .filter(e => e && pos(e.qty))
    .map(e => ({ id: newId(), date: /^\d{4}-\d\d-\d\d$/.test(e.date) ? e.date : today(),
      qty: e.qty, house: Math.min(num(e.house, 0), e.qty), sold: !!e.sold,
      ...(k === 'gold' ? { unit: e.unit === 'g' ? 'g' : 'baht', purity: e.purity === 0.9999 ? 0.9999 : THAI,
        form: e.form === 'physical' ? 'physical' : 'digital',        // entries from before this existed count as digital
        ...(e.move === true ? { move: true, house: 0, sold: false } : {}) } : {}) }));
  for (const k of ['fx', 'btc', 'gold']) {
    s.live[k] = pos(o.live?.[k]); s.own[k] = pos(o.own?.[k]); s.live.at[k] = num(o.live?.at?.[k]);
  }
  s.opt = { price: String(o.opt?.price ?? ''), prem: String(o.opt?.prem ?? '') };
  s.backup = num(o.backup);
  return s;
}
let seq = 0;
function newId() { return Date.now().toString(36) + '-' + (seq++); }
function today() { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); }
let S;
try { S = clean(JSON.parse(localStorage.getItem(KEY))); } catch { S = blank(); }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); return true; }
  catch { toast('Could not save on this phone. Check that Safari is not in Private mode.'); return false; }
}

/* ---------- numbers ---------- */
const parse = t => { t = String(t).replace(/[,\s$฿%]/g, ''); return /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null; };
const f = (n, max = 0, min = 0) => n.toLocaleString('en-US', { maximumFractionDigits: max, minimumFractionDigits: min });
const usd = n => n == null ? '$–' : '$' + f(n);
const thb = n => n == null ? '฿–' : '฿' + f(n);
const pair = v => `<b class="ink">${usd(v.usd)}</b><br><span class="dim">${thb(v.thb)}</span>`;   // dollars first, baht under
const day = d => new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/* ---------- money maths ---------- */
const fx = () => S.own.fx ?? S.live.fx;                       // baht per dollar
const btcUsd = () => S.own.btc ?? S.live.btc;
const fromUsd = u => ({ usd: u, thb: u == null || !fx() ? null : u * fx() });
const fromThb = t => ({ usd: t == null || !fx() ? null : t / fx(), thb: t });
const grams = e => e.unit === 'g' ? 1 : BAHT_G;

function goldBahtWeight() {                                   // ฿ for one baht-weight of 96.5%
  if (S.own.gold) return S.own.gold;
  return S.live.gold && fx() ? S.live.gold / OZ * THAI * BAHT_G * fx() : null;
}
function held(kind, list = S[kind]) {                         // all / house / savings
  const t = { all: 0, house: 0, fine: 0, fineHouse: 0 };
  for (const e of list) {
    if (e.move) continue;                 // digital to physical: the total does not change
    const m = (e.sold ? -1 : 1) * (kind === 'gold' ? grams(e) : 1), p = e.purity ?? 1;
    t.all += m * e.qty; t.house += m * e.house;
    t.fine += m * e.qty * p; t.fineHouse += m * e.house * p;
  }
  for (const k in t) if (Math.abs(t[k]) < 1e-9) t[k] = 0;
  t.save = t.all - t.house; if (Math.abs(t.save) < 1e-9) t.save = 0;
  return t;
}
function forms(list = S.gold, purity = null) {                // grams held as digital / physical
  const t = { digital: { all: 0, fine: 0 }, physical: { all: 0, fine: 0 } };
  const add = (k, g, p) => { t[k].all += g; t[k].fine += g * p; };
  for (const e of list) {
    if (purity && e.purity !== purity) continue;
    const g = e.qty * grams(e);
    if (e.move) { add('digital', -g, e.purity); add('physical', g, e.purity); }
    else add(e.form, e.sold ? -g : g, e.purity);
  }
  for (const x of Object.values(t)) for (const k in x) if (Math.abs(x[k]) < 1e-6) x[k] = 0;
  return t;
}
const FORMS = [['digital', 'Digital'], ['physical', 'Physical']];
function value(kind, qtyOrFine) {
  if (!qtyOrFine) return { usd: 0, thb: 0 };
  if (kind === 'btc') return fromUsd(btcUsd() ? qtyOrFine * btcUsd() : null);
  const bw = goldBahtWeight();
  if (bw) return fromThb(qtyOrFine / (THAI * BAHT_G) * bw);
  return fromUsd(S.live.gold ? qtyOrFine / OZ * S.live.gold : null);
}
const wefunderNow = () => S.bal.wfNow ?? S.bal.wfIn;

function assets() {
  const b = held('btc'), g = held('gold');
  return [
    { id: 'pf', name: 'Provident fund', all: fromThb(S.bal.pf) },
    { id: 'btc', name: 'Bitcoin', sub: f(b.all, 8) + ' BTC', all: value('btc', b.all), house: value('btc', b.house), q: b, unit: ' BTC' },
    { id: 'gold', name: 'Gold', sub: f(g.all / BAHT_G, 3) + ' baht weight', all: value('gold', g.fine), house: value('gold', g.fineHouse), q: g, forms: forms() },
    { id: 'wf', name: 'Wefunder', sub: usd(S.bal.wfIn) + ' put in', all: fromUsd(wefunderNow()) },
    { id: 'thai', name: 'Thai savings account', all: fromThb(S.bal.thai) },
    { id: 'schwab', name: 'Charles Schwab', all: fromUsd(S.bal.schwab) }
  ];
}
const isZero = v => v.usd === 0 || v.thb === 0;

/* ---------- main screen ---------- */
function render() {
  const A = assets(), missing = []; let all = 0, house = 0;
  for (const a of A) {
    if (isZero(a.all)) continue;
    if (a.all.usd == null) { missing.push(a.name); continue; }
    all += a.all.usd; house += a.house?.usd ?? 0;
  }
  const T = fromUsd(all), H = fromUsd(house), V = fromUsd(all - house);
  $('tUsd').textContent = usd(T.usd); $('tThb').textContent = thb(T.thb);
  $('sUsd').textContent = usd(V.usd); $('sThb').textContent = thb(V.thb);
  $('hUsd').textContent = usd(H.usd); $('hThb').textContent = thb(H.thb);
  $('bS').style.flex = all ? (all - house) / all : 1; $('bH').style.flex = all ? house / all : 0;
  $('bH').hidden = !house; $('bS').hidden = all > 0 && all - house < 0.005;
  $('warn').hidden = !missing.length;
  $('warn').textContent = 'Not in this total yet, because a price is missing: ' + missing.join(', ') + '.';

  $('rows').innerHTML = A.map(a => {
    const v = isZero(a.all) ? { usd: 0, thb: 0 } : a.all;
    const sp = a.q && a.q.house > 0 ? `<span class="bh num"><span>Savings ${usd(a.all.usd == null ? null : a.all.usd - a.house.usd)}</span><span>House ${usd(a.house.usd)}</span></span>` : '';
    const fm = a.forms ? FORMS.map(([k, n]) => { const x = value('gold', a.forms[k].fine);
      return `<span class="bh num"><span>${n} · ${f(a.forms[k].all / BAHT_G, 3)} baht wt</span><span><span class="ink">${usd(x.usd)}</span> ${thb(x.thb)}</span></span>`; }).join('') : '';
    return `<button class="row" data-open="${a.id}"><b>${a.name}</b><b class="r num">${usd(v.usd)}</b>
      <span class="dim num">${a.sub ?? ''}</span><span class="dim r num">${thb(v.thb)}</span>${fm}${sp}</button>`;
  }).join('');

  const bw = goldBahtWeight(), tag = k => S.own[k] ? ' (yours)' : '';
  $('pl').innerHTML = `<dt>1 US dollar${tag('fx')}</dt><dd>${fx() ? '฿' + f(fx(), 2, 2) : 'No price yet'}</dd>
    <dt>1 bitcoin${tag('btc')}</dt><dd>${btcUsd() ? usd(btcUsd()) : 'No price yet'}</dd>
    <dt>Gold, 1 baht weight${tag('gold')}</dt><dd>${bw ? pair(fromThb(bw)) : 'No price yet'}</dd>`;
  showWhen();
}
let busy = false, failed = [];
function showWhen() {
  const names = { fx: 'dollar rate', btc: 'bitcoin', gold: 'gold' };
  const ts = Object.values(S.live.at).filter(Boolean);
  let t = busy ? 'Getting prices…' : ts.length ? 'Checked ' + new Date(Math.min(...ts)).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '.' : '';
  if (!busy && failed.length) t += ` Could not update ${failed.map(k => names[k]).join(', ')}; using the last saved price if there is one.`;
  $('when').textContent = t.trim();
  $('refresh').disabled = busy;
}

/* ---------- live prices: each has a backup source ---------- */
async function get(url, pick) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 9000);
  try {
    const r = await fetch(url, { signal: c.signal, cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    const n = Number(pick(await r.json()));
    if (!(n > 0 && isFinite(n))) throw new Error('bad price');
    return n;
  } finally { clearTimeout(t); }
}
const SOURCES = {
  fx: [['https://open.er-api.com/v6/latest/USD', j => j.rates.THB],
       ['https://api.frankfurter.dev/v1/latest?base=USD&symbols=THB', j => j.rates.THB]],
  btc: [['https://api.coinbase.com/v2/prices/BTC-USD/spot', j => j.data.amount],
        ['https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd', j => j.bitcoin.usd]],
  gold: [['https://api.gold-api.com/price/XAU', j => j.price],
         ['https://xaus.com/api/v1/spot?compact=1', j => j.spot_usd_oz]]
};
async function refresh() {
  if (busy) return; busy = true; showWhen();
  const bad = [];
  await Promise.all(Object.keys(SOURCES).map(async k => {
    for (const [u, p] of SOURCES[k]) {
      try { S.live[k] = await get(u, p); S.live.at[k] = Date.now(); return; } catch { /* try the next one */ }
    }
    bad.push(k);
  }));
  failed = bad; busy = false; save(); render();
}

/* ---------- sheets ---------- */
const dlg = $('dlg'), sheet = $('sheet');
let cur = null, edit = null;
const head = t => `<div class="top"><h2 id="dlgT">${t}</h2><button class="link" data-act="close">Done</button></div>`;
const field = (id, label, help, val, ph = '0') =>
  `<label for="${id}">${label}${help ? `<span>${help}</span>` : ''}</label><input id="${id}" inputmode="decimal" autocomplete="off" placeholder="${ph}" value="${val ?? ''}">`;
const shown = n => n ? f(n, 8) : '';
const BAL = {
  pf: ['Provident fund', [['pf', 'Current amount in baht', '']], v => fromThb(v.pf)],
  thai: ['Thai savings account', [['thai', 'Current balance in baht', '']], v => fromThb(v.thai)],
  schwab: ['Charles Schwab', [['schwab', 'Amount in US dollars', '']], v => fromUsd(v.schwab)],
  wf: ['Wefunder', [['wfIn', 'Amount you put in, in US dollars', ''], ['wfNow', 'What you think it is worth now', 'In US dollars. Left empty, the total uses the amount you put in.']], v => fromUsd(v.wfNow ?? v.wfIn)]
};
function open(id) {
  cur = id; edit = null; draw(); sheet.scrollTop = 0;
  if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
}
function draw() {
  if (BAL[cur]) return drawBal();
  if (cur === 'settings') return drawSettings();
  drawLedger();
}
function drawBal() {
  const [t, fs] = BAL[cur];
  sheet.innerHTML = head(t) + fs.map(([k, l, h]) => field('i_' + k, l, h, k === 'wfNow' && S.bal.wfNow === 0 ? '0' : shown(S.bal[k]))).join('') +
    `<p class="dim num" id="conv" style="margin-top:12px"></p><p class="err" id="err" role="alert"></p><button class="go" data-act="saveBal">Save</button>`;
  conv();
}
function readBal() {
  const v = {}, bad = [];
  for (const [k, l] of BAL[cur][1]) {
    const t = $('i_' + k).value.trim();
    v[k] = t === '' ? (k === 'wfNow' ? null : 0) : parse(t);
    if (t !== '' && v[k] == null) bad.push(l);
  }
  return { v, bad };
}
function conv() {
  const { v, bad } = readBal(); if (bad.length) { $('conv').textContent = ''; return; }
  const c = BAL[cur][2](v); let t = `${thb(c.thb)} = ${usd(c.usd)}`;
  if (cur === 'wf' && v.wfNow != null && v.wfIn) { const g = v.wfNow - v.wfIn; t += ` · ${g < 0 ? 'down' : 'up'} ${usd(Math.abs(g))} (${f(Math.abs(g) / v.wfIn * 100, 1)}%)`; }
  $('conv').textContent = t;
}

const qtyText = (e, q) => cur === 'btc' ? f(q, 8) + ' BTC' : f(q, 4) + (e.unit === 'g' ? ' g' : ' baht wt');
function drawLedger() {
  const k = cur, h = held(k), gold = k === 'gold';
  const line = (label, q, fine) => { const v = value(k, fine);
    return `<dt><span class="ink">${label}</span><br><span class="dim">${gold ? f(q / BAHT_G, 3) + ' baht wt' : f(q, 8) + ' BTC'}</span></dt><dd>${pair(v)}</dd>`; };
  const fm = gold ? forms() : null;
  const e = edit ?? { sold: false, unit: 'baht', purity: THAI, form: 'digital' };
  const list = [...S[k]].sort((a, b) => b.date.localeCompare(a.date) || (S[k].indexOf(b) - S[k].indexOf(a)));
  const tot = value(k, gold ? h.fine : h.all);
  sheet.innerHTML = head(gold ? 'Gold' : 'Bitcoin') + `
  <div class="sum num"><div class="big">${gold ? f(h.all / BAHT_G, 3) + ' baht weight' : f(h.all, 8) + ' BTC'}</div>
   <div>${gold ? f(h.all, 2) + ' g · ' : ''}${usd(tot.usd)} · ${thb(tot.thb)}</div>
   <dl style="margin:12px 0 0">${gold ? FORMS.map(([k, n]) => line(n, fm[k].all, fm[k].fine)).join('') : ''}${line('Savings', h.save, gold ? h.fine - h.fineHouse : h.save)}${line('House', h.house, gold ? h.fineHouse : h.house)}</dl></div>
  <h3>${edit ? 'Edit entry' : 'Add an entry'}</h3>
  <div class="seg" style="margin-top:10px${gold ? ';grid-template-columns:1fr 1fr 1fr' : ''}"><button data-act="buy">Bought</button><button data-act="sell">Sold</button>${gold ? '<button data-act="move">Move</button>' : ''}</div>
  ${gold ? `<p class="dim" data-for="move" style="margin-top:12px">Digital to physical, for when you withdraw gold from the vendor. Your total, savings and house amounts stay the same.</p>
  <div data-for="trade"><label for="e_form">Digital or physical</label><select id="e_form"><option value="digital">Digital (held by the vendor)</option><option value="physical"${e.form === 'physical' ? ' selected' : ''}>Physical (in your hands)</option></select></div>` : ''}
  ${gold ? `<label for="e_unit">Weighed in</label><select id="e_unit"><option value="baht">Baht weight (15.244 g)</option><option value="g"${e.unit === 'g' ? ' selected' : ''}>Grams</option></select>
  <label for="e_pur">Purity</label><select id="e_pur"><option value="0.965">96.5% (Thai standard)</option><option value="0.9999"${e.purity === 0.9999 ? ' selected' : ''}>99.99%</option></select>` : ''}
  ${field('e_qty', 'Total amount', gold ? '' : 'In bitcoin', shown(e.qty), gold ? '1' : '0.01')}
  ${gold ? '<div class="quick" data-for="move"><button data-act="allDigital">All digital gold of this purity</button></div>' : ''}
  <div data-for="trade">${field('e_house', 'How much of that is house money', 'The rest counts as savings', shown(e.house))}
  <div class="quick"><button data-act="h0">None</button><button data-act="h5">Half</button><button data-act="h1">All</button></div></div>
  <label for="e_date">Date</label><input type="date" id="e_date" value="${e.date ?? today()}">
  <p class="err" id="err" role="alert"></p>
  <button class="go" data-act="saveEntry">${edit ? 'Save changes' : 'Add entry'}</button>
  ${edit ? '<button class="alt" data-act="cancel">Cancel edit</button>' : ''}
  <h3>History</h3>
  ${list.length ? `<ul class="log num">${list.map(x => `<li><span><b>${x.move ? '→ ' : x.sold ? '−' : '+'}${qtyText(x, x.qty)}</b><br><span class="dim">${day(x.date)}${x.house ? ` · ${qtyText(x, x.house)} house` : ''}${x.move ? ' · digital to physical' : x.form ? ' · ' + x.form : ''}${x.purity === 0.9999 ? ' · 99.99%' : ''}</span></span>
   <button class="link" data-act="edit" data-id="${x.id}">Edit</button><button class="del" data-act="del" data-id="${x.id}">Delete</button></li>`).join('')}</ul>` : '<p class="dim" style="margin-top:8px">Nothing yet. To start, add what you already hold as one entry.</p>'}`;
  press(e.move ? 'move' : e.sold ? 'sell' : 'buy');
}
function check(k, list) {                 // neither pot may go below zero
  const h = held(k, list);
  if (h.house < 0 || h.fineHouse < -1e-9) return 'That would leave less than zero in the house share.';
  if (h.save < 0 || h.fine - h.fineHouse < -1e-9) return 'That would leave less than zero in the savings share.';
  if (k === 'gold') for (const [id, x] of Object.entries(forms(list))) if (x.all < 0 || x.fine < 0) return `That would leave less than zero ${id} gold.`;
  return '';
}
function saveEntry() {
  const err = t => { $('err').textContent = t; };
  const mode = sheet.querySelector('.seg [aria-pressed=true]').dataset.act, move = mode === 'move';
  const qty = parse($('e_qty').value), ht = move ? '' : $('e_house').value.trim(), house = ht === '' ? 0 : parse(ht);
  if (!qty) return err('Enter the total amount as a number above zero.');
  if (house == null) return err('Enter the house share as a number, or leave it empty.');
  if (house > qty) return err('The house share cannot be more than the total amount.');
  const e = { id: edit?.id ?? newId(), date: $('e_date').value || today(), qty, house, sold: mode === 'sell' };
  if (cur === 'gold') { e.unit = $('e_unit').value; e.purity = Number($('e_pur').value); e.form = $('e_form').value; if (move) e.move = true; }
  const next = edit ? S[cur].map(x => x.id === e.id ? e : x) : [...S[cur], e];
  if (move && forms(next, e.purity).digital.all < 0) return err('You do not hold that much digital gold of this purity.');
  const bad = check(cur, next); if (bad) return err(bad);
  const was = edit; S[cur] = next; edit = null;
  if (save()) toast(was ? 'Changes saved' : move ? 'Moved to physical' : 'Entry added');
  render(); draw(); dlg.scrollTop = 0;
}
function del(id) {
  const k = cur, before = S[k], next = before.filter(x => x.id !== id), bad = check(k, next);
  if (bad) { $('err').textContent = 'Cannot delete this entry. ' + bad; $('err').scrollIntoView({ block: 'center' }); return; }
  S[k] = next; edit = null; save(); render(); draw();
  toast('Entry deleted', () => { S[k] = before; save(); render(); if (dlg.open && cur === k) draw(); });
}

function drawSettings() {
  sheet.innerHTML = head('Prices and backup') + `
  <p class="dim">Leave a box empty to use the live price.</p>
  ${field('p_fx', 'Baht for 1 US dollar', '', shown(S.own.fx), S.live.fx ? f(S.live.fx, 2) : 'Live')}
  ${field('p_btc', 'US dollars for 1 bitcoin', '', shown(S.own.btc), S.live.btc ? f(S.live.btc) : 'Live')}
  ${field('p_gold', 'Baht for 1 baht weight of gold', 'The live figure is worked out from the world price, so it differs a little from the gold shop’s. For an exact match, enter the shop’s bar buying price.', shown(S.own.gold), 'Live')}
  <p class="err" id="err" role="alert"></p><button class="go" data-act="saveOwn">Save prices</button>
  <h3>Backup</h3><p class="dim">Your numbers are stored only on this phone. Deleting the app icon erases them, so save a copy to Files or iCloud now and then. ${S.backup ? 'Last backup: ' + new Date(S.backup).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + '.' : 'No backup yet.'}</p>
  <button class="alt" data-act="backup">Save a backup</button><button class="alt" data-act="restore">Restore from a backup</button>
  <p class="dim" style="margin-top:20px">Prices: <a class="link" href="https://www.exchangerate-api.com">Rates By Exchange Rate API</a>, Frankfurter, Coinbase, CoinGecko, Gold-API, <a class="link" href="https://xaus.com">xaus.com</a>. The dollar rate updates once a day.</p>`;
}
function saveOwn() {
  const v = {};
  for (const k of ['fx', 'btc', 'gold']) {
    const t = $('p_' + k).value.trim(); v[k] = t === '' ? null : parse(t);
    if (t !== '' && !v[k]) { $('err').textContent = 'Each price must be a number above zero, or empty.'; return; }
  }
  S.own = v; if (save()) toast('Prices saved'); render(); dlg.close();
}
async function backup() {
  const text = JSON.stringify({ app: KEY, ...S }, null, 1), name = `savings-backup-${today()}.json`;
  const file = new File([text], name, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9e3); }
    S.backup = Date.now(); save(); draw();
  } catch (e) { if (e.name !== 'AbortError') toast('The backup could not be saved. Try again.'); }
}
$('file').onchange = async ev => {
  const file = ev.target.files[0]; ev.target.value = ''; if (!file) return;
  try {
    const o = JSON.parse(await file.text()); if (o.app !== KEY) throw 0;
    const before = S, next = clean(o);
    if (check('btc', next.btc) || check('gold', next.gold)) throw 0;
    S = next; save(); render(); loadOpt(); dlg.close();
    toast('Backup restored', () => { S = before; save(); render(); loadOpt(); });
  } catch { toast('That file is not a backup from this app.'); }
};

/* ---------- options ---------- */
function calc() {
  const p = parse($('oPrice').value), m = parse($('oPrem').value), ok = p > 0 && m != null, r = ok ? m / p * 100 : 0;
  $('oRet').textContent = ok ? f(r, 2, 2) + '%' : '–';
  $('oYr').textContent = ok ? f(r * 12, 2, 2) + '%' : '–';
  $('oOne').textContent = ok ? `One contract (100 shares) pays $${f(m * 100, 2)} against $${f(p * 100, 2)} of stock at that price. Before fees; × 12 assumes the same return every month.` : 'Enter both numbers to see the return.';
}
function loadOpt() { $('oPrice').value = S.opt.price; $('oPrem').value = S.opt.prem; calc(); }
for (const i of ['oPrice', 'oPrem']) $(i).oninput = () => { S.opt = { price: $('oPrice').value, prem: $('oPrem').value }; save(); calc(); };
$('oClear').onclick = () => { S.opt = { price: '', prem: '' }; save(); loadOpt(); $('oPrice').focus(); };

/* ---------- wiring ---------- */
let tt;
function toast(t, undo) {
  const el = $('toast'); clearTimeout(tt); el.textContent = t;
  if (undo) { const b = document.createElement('button'); b.textContent = 'Undo'; b.style.cssText = 'float:right;font-weight:700;min-height:0;padding:0 4px;text-decoration:underline'; b.onclick = () => { el.hidden = true; undo(); }; el.append(b); }
  (dlg.open ? dlg : document.body).append(el); el.hidden = false;   // a dialog covers anything outside it
  tt = setTimeout(() => { el.hidden = true; }, undo ? 7000 : 2500);
}
dlg.addEventListener('close', () => { document.body.append($('toast')); });
const setHouse = x => { const q = parse($('e_qty').value); if (q) $('e_house').value = x ? String(+(q * x).toFixed(8)) : '0'; else $('err').textContent = 'Enter the total amount first.'; };
const press = mode => {
  for (const b of sheet.querySelectorAll('.seg button')) b.setAttribute('aria-pressed', b.dataset.act === mode);
  for (const x of sheet.querySelectorAll('[data-for]')) x.hidden = (x.dataset.for === 'move') !== (mode === 'move');
};
const digitalLeft = p => forms(S.gold.filter(x => x.id !== edit?.id), p).digital.all;   // grams that can still be moved
function pressMove() {
  press('move');
  const other = $('e_pur').value === '0.965' ? 0.9999 : THAI;
  if (digitalLeft(Number($('e_pur').value)) <= 0 && digitalLeft(other) > 0) $('e_pur').value = String(other);
}
function allDigital() {
  const g = digitalLeft(Number($('e_pur').value));
  if (g > 0) $('e_qty').value = String(+(g / grams({ unit: $('e_unit').value })).toFixed(8));
  else $('err').textContent = 'You have no digital gold of this purity to move.';
}
const ACT = {
  close: () => dlg.close(), saveEntry, saveOwn, backup, restore: () => $('file').click(),
  buy: () => press('buy'), sell: () => press('sell'), move: pressMove, allDigital, h0: () => setHouse(0), h5: () => setHouse(.5), h1: () => setHouse(1),
  cancel: () => { edit = null; draw(); }, del: b => del(b.dataset.id),
  edit: b => { edit = S[cur].find(x => x.id === b.dataset.id); draw(); $('e_qty').scrollIntoView({ block: 'center' }); },
  saveBal: () => { const { v, bad } = readBal(); if (bad.length) { $('err').textContent = 'Enter numbers only, for example 250,000.'; return; }
    Object.assign(S.bal, v); if (save()) toast('Saved'); render(); dlg.close(); }
};
document.addEventListener('click', ev => {
  if (ev.target === dlg) return dlg.close();
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.open) open(b.dataset.open);
  else if (b.dataset.act) ACT[b.dataset.act](b);
  else if (b.dataset.tab) tab(b.dataset.tab);
});
sheet.addEventListener('input', () => { if (BAL[cur]) conv(); if ($('err')) $('err').textContent = ''; });
function tab(t) {
  for (const x of ['savings', 'options']) { $(x).hidden = x !== t; const b = document.querySelector(`[data-tab=${x}]`); x === t ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); }
  scrollTo(0, 0);
}
$('refresh').onclick = refresh;
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - Math.min(...['fx', 'btc', 'gold'].map(k => S.live.at[k] ?? 0)) > 3e5) refresh(); });
tab('savings'); loadOpt(); render(); refresh();
navigator.storage?.persist?.();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
