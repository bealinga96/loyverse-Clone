'use strict';
/* ===== Butil POS - application logic ===== */

const NAV = [
  { id: 'dashboard',  icon: '📊', label: 'Dashboard',  roles: ['admin'] },
  { id: 'pos',        icon: '🛒', label: 'Sales (POS)', roles: ['admin', 'staff'] },
  { id: 'receipts',   icon: '🧾', label: 'Receipts',   roles: ['admin', 'staff'] },
  { id: 'inventory',  icon: '📦', label: 'Inventory',  roles: ['admin'] },
  { id: 'stocks',     icon: '🧂', label: 'Stocks',     roles: ['admin'] },
  { id: 'categories', icon: '🏷️', label: 'Categories', roles: ['admin'] },
  { id: 'accounts',   icon: '👤', label: 'Accounts',   roles: ['admin'] },
  { id: 'reports',    icon: '📈', label: 'Reports',    roles: ['admin'] },
  { id: 'cloud',      icon: '☁️', label: 'Cloud Sync', roles: ['admin'] },
  { id: 'printer',    icon: '🖨️', label: 'Printer',    roles: ['admin', 'staff'] }
];

let S = null;            // current session {username, role, name, sessionId}
let page = null;         // current page id
let heartbeat = null;

/* ---------- helpers ---------- */
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2400);
}
function openModal(html, cls) {
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = '<div class="modal ' + (cls || '') + '">' + html + '</div>';
  $('#modal-root').appendChild(o);
  return o;
}
function closeModal(o) { if (o && o.parentNode) o.parentNode.removeChild(o); }
function confirmBox(title, msg, okLabel, danger) {
  return new Promise(res => {
    const o = openModal('<h3>' + esc(title) + '</h3><p>' + msg + '</p><div class="actions"><button class="btn btn-ghost" data-x="0">Cancel</button><button class="btn ' + (danger ? 'btn-danger' : 'btn-primary') + '" data-x="1">' + esc(okLabel || 'OK') + '</button></div>');
    $$('[data-x]', o).forEach(b => b.onclick = () => { closeModal(o); res(b.dataset.x === '1'); });
  });
}
const D = () => Store.data;
const catName = id => (D().categories.find(c => c.id === id) || { name: 'Uncategorized' }).name;
const todayKey = () => dKey(new Date());
function weekStart(d) { d = new Date(d); d.setHours(0, 0, 0, 0); const k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return d; }
function periodRange(p) {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth();
  if (p === 'daily') return [dKey(n), dKey(n)];
  if (p === 'weekly') { const s = weekStart(n), e = new Date(s); e.setDate(e.getDate() + 6); return [dKey(s), dKey(e)]; }
  if (p === 'monthly') return [dKey(new Date(y, m, 1)), dKey(new Date(y, m + 1, 0))];
  if (p === 'quarterly') { const q = Math.floor(m / 3) * 3; return [dKey(new Date(y, q, 1)), dKey(new Date(y, q + 3, 0))]; }
  if (p === 'annual') return [y + '-01-01', y + '-12-31'];
  return ['', ''];
}
const saleProfit = s => s.items.reduce((a, i) => a + (i.price - (i.cost || 0)) * i.qty, 0) - (+s.discountAmount || 0);
const activeSales = () => D().sales.filter(s => s.status !== 'refunded');

/* ======================= LOGIN / LOGOUT ======================= */
function closeDanglingSessions() {
  let seen = null; try { seen = JSON.parse(localStorage.getItem('butil_seen')); } catch (e) {}
  let changed = false;
  D().sessions.forEach(s => {
    if (!s.timeOut) {
      s.timeOut = (seen && seen.id === s.id && seen.t) ? seen.t : s.timeIn;
      s.auto = true; changed = true;
    }
  });
  if (changed) Store.save();
}
function askStaffName() {
  return new Promise(res => {
    const o = openModal('<h3>Welcome!</h3><p class="muted">Please enter your name to continue to the POS and Receipts.</p>' +
      '<label for="sn">Staff name</label><input id="sn" type="text" maxlength="40" autocomplete="off">' +
      '<div id="sn-err" class="error" hidden>Please enter your name (at least 2 characters).</div>' +
      '<div class="actions"><button class="btn btn-ghost" id="sn-cancel">Cancel</button><button class="btn btn-primary" id="sn-ok">Continue</button></div>');
    const inp = $('#sn', o); setTimeout(() => inp.focus(), 50);
    const go = () => { const v = inp.value.trim().replace(/\s+/g, ' '); if (v.length < 2) { $('#sn-err', o).hidden = false; return; } closeModal(o); res(v); };
    $('#sn-ok', o).onclick = go;
    inp.onkeydown = e => { if (e.key === 'Enter') go(); };
    $('#sn-cancel', o).onclick = () => { closeModal(o); res(null); };
  });
}
async function doLogin(e) {
  e.preventDefault();
  const u = $('#login-user').value.trim(), p = $('#login-pass').value, err = $('#login-error');
  const acc = USERS[u];
  if (!acc || acc.pass !== p) { err.textContent = 'Incorrect username or password.'; err.hidden = false; return; }
  err.hidden = true;
  closeDanglingSessions();
  let name = 'Administrator', sessionId = null;
  if (acc.role === 'staff') {
    name = await askStaffName();
    if (!name) return;
    sessionId = Store.uid();
    D().sessions.push({ id: sessionId, username: u, name, timeIn: new Date().toISOString(), timeOut: null });
    Store.save();
    const beat = () => { try { localStorage.setItem('butil_seen', JSON.stringify({ id: sessionId, t: new Date().toISOString() })); } catch (e) {} };
    beat(); heartbeat = setInterval(beat, 20000);
  }
  S = { username: u, role: acc.role, name, sessionId };
  $('#login-form').reset();
  $('#login-screen').hidden = true;
  $('#app').hidden = false;
  buildNav();
  go(acc.role === 'admin' ? 'dashboard' : 'pos');
}
function doLogout() {
  if (S && S.sessionId) {
    const s = D().sessions.find(x => x.id === S.sessionId);
    if (s && !s.timeOut) { s.timeOut = new Date().toISOString(); Store.save(); }
  }
  clearInterval(heartbeat); heartbeat = null;
  try { localStorage.removeItem('butil_seen'); } catch (e) {}
  S = null; page = null; cart = []; disc = { type: 'none', value: '' }; renderCart.tend = '';
  $$('.overlay').forEach(closeModal);
  $('#app').hidden = true;
  $('#login-screen').hidden = false;
  $('#sidenav').classList.remove('open'); $('#scrim').classList.remove('show');
}

/* ======================= NAV / ROUTER ======================= */
function buildNav() {
  $('#nav-user').innerHTML = '<b>' + esc(S.name) + '</b>' + (S.role === 'admin' ? 'Admin account' : 'Staff account');
  $('#nav-list').innerHTML = NAV.filter(n => n.roles.includes(S.role))
    .map(n => '<li><button data-p="' + n.id + '" title="' + esc(n.label) + '"><span>' + n.icon + '</span><span class="nl">' + n.label + '</span></button></li>').join('');
  $$('#nav-list button').forEach(b => b.onclick = () => go(b.dataset.p));
}
function toggleNav(open) {
  $('#sidenav').classList.toggle('open', open);
  $('#scrim').classList.toggle('show', open);
}
function go(p) {
  const item = NAV.find(n => n.id === p);
  if (!S || !item || !item.roles.includes(S.role)) return;   // role guard
  page = p; toggleNav(false);
  $$('#nav-list button').forEach(b => b.classList.toggle('active', b.dataset.p === p));
  $('#page-title').textContent = item.label;
  const c = $('#content'); c.scrollTop = 0;
  ({ dashboard: pgDashboard, pos: pgPOS, receipts: pgReceipts, inventory: pgInventory, stocks: pgStocks, printer: pgPrinter,
     categories: pgCategories, accounts: pgAccounts, reports: pgReports, cloud: pgCloud })[p](c);
}

/* ======================= DASHBOARD ======================= */
let dashMode = 'daily';
function buckets(mode) {
  const out = [], now = new Date(); now.setHours(0, 0, 0, 0);
  if (mode === 'daily') for (let i = 13; i >= 0; i--) { const d = new Date(now); d.setDate(d.getDate() - i); out.push({ start: d, end: new Date(d.getTime() + 864e5), label: (d.getMonth() + 1) + '/' + d.getDate() }); }
  if (mode === 'weekly') for (let i = 11; i >= 0; i--) { const d = weekStart(now); d.setDate(d.getDate() - 7 * i); const e = new Date(d); e.setDate(e.getDate() + 7); out.push({ start: d, end: e, label: (d.getMonth() + 1) + '/' + d.getDate() }); }
  if (mode === 'monthly') for (let i = 11; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); const e = new Date(d.getFullYear(), d.getMonth() + 1, 1); out.push({ start: d, end: e, label: d.toLocaleString('en', { month: 'short' }) + (d.getMonth() === 0 || i === 11 ? " '" + String(d.getFullYear()).slice(2) : '') }); }
  const sales = activeSales();
  out.forEach(b => { b.value = 0; });
  sales.forEach(s => { const t = new Date(s.date).getTime(); const b = out.find(x => t >= x.start.getTime() && t < x.end.getTime()); if (b) b.value += saleProfit(s); });
  return out;
}
function chartWidth(c) {
  const cs = getComputedStyle(c);
  return c.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 34;
}
function lineChart(pts, width) {
  const W = Math.max(300, Math.min(1100, Math.round(width || 640))), H = W < 480 ? 220 : 260, L = W < 420 ? 46 : 62, R = 14, T = 16, B = 34;
  const max = Math.max(1, ...pts.map(p => p.value));
  const nice = (() => { const e = Math.pow(10, Math.floor(Math.log10(max))); const f = max / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e; })();
  const x = i => L + (pts.length === 1 ? (W - L - R) / 2 : i * (W - L - R) / (pts.length - 1));
  const y = v => T + (H - T - B) * (1 - v / nice);
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const v = nice * i / 4, yy = y(v);
    g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" stroke="#e2dcc6"/><text x="' + (L - 8) + '" y="' + (yy + 4) + '" font-size="11" text-anchor="end" fill="#6b6a5a">' + Math.round(v).toLocaleString() + '</text>';
  }
  const step = Math.ceil(pts.length / Math.max(3, Math.floor(W / 80)));
  pts.forEach((p, i) => { if (i % step === 0 || i === pts.length - 1) g += '<text x="' + x(i) + '" y="' + (H - 12) + '" font-size="11" text-anchor="middle" fill="#6b6a5a">' + esc(p.label) + '</text>'; });
  const line = pts.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.value).toFixed(1)).join(' ');
  const area = line + ' L' + x(pts.length - 1) + ' ' + y(0) + ' L' + x(0) + ' ' + y(0) + ' Z';
  const dots = pts.map((p, i) => '<circle cx="' + x(i) + '" cy="' + y(p.value) + '" r="4.5" fill="#b07038" stroke="#fff" stroke-width="2"><title>' + esc(p.label) + ': ' + peso(p.value) + '</title></circle>').join('');
  return '<svg id="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Profit line graph">' + g +
    '<path d="' + area + '" fill="rgba(176,112,56,.14)"/><path d="' + line + '" fill="none" stroke="#18331f" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>' + dots + '</svg>';
}
function pgDashboard(c) {
  const sales = activeSales().slice().sort((a, b) => new Date(b.date) - new Date(a.date));
  const last = sales[0];
  const tk = todayKey();
  const todayProfit = sales.filter(s => dKey(s.date) === tk).reduce((a, s) => a + saleProfit(s), 0);
  const totalProfit = sales.reduce((a, s) => a + saleProfit(s), 0);
  const units = D().products.reduce((a, p) => a + (+p.stock || 0), 0);
  const low = D().products.filter(p => (+p.stock || 0) <= 5);
  const tally = {};
  sales.forEach(s => s.items.forEach(i => { const k = i.name; tally[k] = (tally[k] || 0) + i.qty; }));
  const top = Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topMax = top.length ? top[0][1] : 1;
  /* stocks that are expired or expire within 7 days (most urgent first) */
  const expList = D().ingredients.filter(i => i.exp && daysLeft(i.exp) !== null && daysLeft(i.exp) <= 7).sort((a, b) => daysLeft(a.exp) - daysLeft(b.exp));
  const expBad = expList.filter(i => daysLeft(i.exp) < 0).length;
  const expNotice = expList.length ? '<div class="card exp-notice' + (expBad ? ' has-bad' : '') + '" role="alert"><div class="card-head"><h3>⚠️ Expiration notice</h3><button class="btn btn-ghost btn-sm" id="exp-go">View Stocks</button></div>' +
    '<div class="small muted" style="margin-bottom:6px">' + (expBad ? expBad + ' expired' + (expList.length > expBad ? ' · ' + (expList.length - expBad) + ' expiring within 7 days' : '') : expList.length + ' stock item' + (expList.length > 1 ? 's' : '') + ' expiring within 7 days') + '</div>' +
    expList.slice(0, 8).map(i => '<div class="exp-row"><div><b>' + esc(i.name) + '</b><div class="small muted">' + esc(fmtQty(i)) + ' · ' + fmtDay(i.exp) + '</div></div>' + expTag(i.exp) + '</div>').join('') +
    (expList.length > 8 ? '<div class="small muted" style="margin-top:6px">…and ' + (expList.length - 8) + ' more in Stocks</div>' : '') + '</div>' : '';

  c.innerHTML =
    '<div class="page-head"><h2>Dashboard</h2></div>' + expNotice +
    '<div class="cards">' +
      '<div class="card stat"><div class="k">Most recent profit</div><div class="v">' + (last ? peso(saleProfit(last)) : '—') + '</div><div class="s">' + (last ? esc(last.receiptNo) + ' · ' + fmtDT(last.date) : 'No sales yet') + '</div></div>' +
      '<div class="card stat"><div class="k">Profit today</div><div class="v">' + peso(todayProfit) + '</div><div class="s">All-time: ' + peso(totalProfit) + '</div></div>' +
      '<div class="card stat"><div class="k">Stock count</div><div class="v">' + units.toLocaleString() + ' <span style="font-size:14px;font-weight:600">units</span></div><div class="s">' + D().products.length + ' products · ' + low.length + ' low / out of stock</div></div>' +
    '</div>' +
    '<div class="card"><div class="card-head"><h3>Profit over time</h3><div class="seg" id="dash-seg">' +
      ['daily', 'weekly', 'monthly'].map(m => '<button data-m="' + m + '" class="' + (m === dashMode ? 'on' : '') + '">' + m[0].toUpperCase() + m.slice(1) + '</button>').join('') + '</div></div>' +
      '<div id="chart-box">' + lineChart(buckets(dashMode), chartWidth(c)) + '</div></div>' +
    '<div class="card"><h3>Most purchased products (Top 5)</h3>' +
      (top.length ? top.map((t, i) => '<div class="top-row"><div class="rank">' + (i + 1) + '</div><div><b>' + esc(t[0]) + '</b><div class="bar"><i style="width:' + (t[1] / topMax * 100) + '%"></i></div></div><div><b>' + t[1] + '</b> sold</div></div>').join('') : '<div class="empty">No purchases recorded yet.</div>') + '</div>' +
    (low.length ? '<div class="card"><h3>Low / out of stock</h3>' + low.slice(0, 12).map(p => '<span class="tag">' + esc(p.name) + ' · ' + (+p.stock || 0) + '</span>').join('') + '</div>' : '');
  $$('#dash-seg button', c).forEach(b => b.onclick = () => { dashMode = b.dataset.m; pgDashboard(c); });
  const eg = $('#exp-go', c); if (eg) eg.onclick = () => go('stocks');
}

/* ======================= POS ======================= */
let cart = [];            // [{pid, qty}]
let posCat = 'all', posQ = '';
/* ---- Premium coffee options: Hot / Cold (different prices) + Oat milk add-on ---- */
const OAT_PRICE = 35;
const prodById = id => D().products.find(x => x.id === id);
/* Breakfast & Brunch: the price comes only from the chosen topping (a topping is an Inventory item) */
const lineUnit = (l, p) => {
  if (p.tp) { const t = prodById(l.top); return t ? (+t.price || 0) : 0; }
  return (p.hc ? (l.temp === 'cold' ? +p.priceCold : +p.priceHot) : +p.price) + (l.oat ? OAT_PRICE : 0);
};
const lineTag = l => {
  if (l.top) { const t = prodById(l.top); return t ? ' (' + t.name + ')' : ''; }
  return l.temp ? ' (' + (l.temp === 'cold' ? 'Cold' : 'Hot') + (l.oat ? ', Oat milk' : '') + ')' : '';
};
const qtyOfTop = tid => cart.reduce((a, l) => a + (l.top === tid ? l.qty : 0), 0);
const qtyOf = pid => cart.reduce((a, l) => a + (l.pid === pid ? l.qty : 0), 0);
function cartTotal() { return cart.reduce((a, l) => { const p = D().products.find(x => x.id === l.pid); return a + (p ? lineUnit(l, p) * l.qty : 0); }, 0); }
function cartCount() { return cart.reduce((a, l) => a + l.qty, 0); }

/* ---- discount: custom peso amount, or a fixed 20% for PWD / Senior Citizen ---- */
const DISCOUNTS = { none: { label: '' }, custom: { label: 'Custom' }, pwd: { label: 'PWD 20%', rate: 0.20 }, senior: { label: 'Senior Citizen 20%', rate: 0.20 } };
let disc = { type: 'none', value: '' };
const round2 = n => Math.round((+n || 0) * 100) / 100;
/* The discount applies to ONE item only: the cart line the cashier picks (one unit of it) */
const lineKey = l => [l.pid, l.temp || '', l.oat ? 1 : 0, l.top || ''].join('|');
function discLine() {
  if (disc.type === 'none') return null;
  let l = cart.find(x => lineKey(x) === disc.line);
  if (!l) { l = cart[0] || null; disc.line = l ? lineKey(l) : ''; }
  return l;
}
function discBase() { const l = discLine(), p = l && prodById(l.pid); return p ? lineUnit(l, p) : 0; }
function discItemName() { const l = discLine(), p = l && prodById(l.pid); return p ? p.name + lineTag(l) : ''; }
function cartDiscount() {
  const sub = discBase(); if (sub <= 0) return 0;
  if (disc.type === 'custom') { const v = parseFloat(disc.value); return isNaN(v) || v <= 0 ? 0 : round2(Math.min(v, sub)); }
  const r = (DISCOUNTS[disc.type] || {}).rate; return r ? round2(sub * r) : 0;
}
const cartNet = () => round2(cartTotal() - cartDiscount());
const discLabel = () => (DISCOUNTS[disc.type] || {}).label || '';
function updFab() {
  const fab = $('#cart-fab');
  if (fab) fab.innerHTML = '🛒 <span>' + cartCount() + ' item' + (cartCount() === 1 ? '' : 's') + ' · ' + peso(cartNet()) + '</span>';
}
function addToCart(pid, opt) {
  const p = D().products.find(x => x.id === pid); if (!p) return;
  const temp = p.hc ? ((opt && opt.temp) || 'hot') : '', oat = !!(p.hc && opt && opt.oat);
  const top = p.tp ? ((opt && opt.top) || '') : '';
  if (p.tp) {
    const t = prodById(top);
    if (!t || !t.topping) { toast('Choose a topping'); return; }
    if (qtyOfTop(top) + 1 > (+t.stock || 0)) { toast(t.stock > 0 ? t.name + ': only ' + t.stock + ' in stock' : t.name + ' is out of stock'); return; }
  }
  if (qtyOf(pid) + 1 > (+p.stock || 0)) { toast(p.stock > 0 ? 'Only ' + p.stock + ' in stock' : p.name + ' is out of stock'); return; }
  const l = cart.find(x => x.pid === pid && (x.temp || '') === temp && !!x.oat === oat && (x.top || '') === top);
  if (l) l.qty++; else cart.push({ pid, qty: 1, temp, oat, top });
  renderCart();
}
/* tapping a product: premium coffees ask Hot or Cold (+ optional oat milk) first, everything else adds straight away */
function tapProduct(pid) {
  const p = D().products.find(x => x.id === pid); if (!p) return;
  if (p.topping) { toast('Toppings are chosen when ordering Waffle, French Toast or Pancake'); return; }
  if (p.tp) { tapTopping(p); return; }
  if (!p.hc) { addToCart(pid); return; }
  if ((+p.stock || 0) <= 0) { toast(p.name + ' is out of stock'); return; }
  let temp = 'hot', oat = false;
  const o = openModal('<h3 class="opt-title">' + esc(p.name) + '</h3><div class="opt-sub">' + esc(catName(p.category)) + '</div>' +
    '<label class="opt-label">Hot or cold?</label><div class="opt-row">' +
      '<button type="button" class="opt on" data-t="hot"><span class="on-name">\u2615 Hot</span><span class="on-price">' + peso(p.priceHot) + '</span></button>' +
      '<button type="button" class="opt" data-t="cold"><span class="on-name">\ud83e\uddca Cold</span><span class="on-price">' + peso(p.priceCold) + '</span></button></div>' +
    '<label class="opt-label">Add-on</label><div class="opt-row">' +
      '<button type="button" class="opt" id="o-oat"><span class="on-name">\ud83c\udf3e Oat Milk</span><span class="on-price">+' + peso(OAT_PRICE) + '</span></button></div>' +
    '<div class="opt-total"><span>Price</span><b id="o-total"></b></div>' +
    '<div class="actions"><button class="btn btn-ghost" id="o-cancel">Cancel</button><button class="btn btn-primary" id="o-add">Add to order</button></div>');
  const upd = () => {
    $$('[data-t]', o).forEach(b => b.classList.toggle('on', b.dataset.t === temp));
    $('#o-oat', o).classList.toggle('on', oat);
    $('#o-total', o).textContent = peso(lineUnit({ temp, oat }, p));
  };
  $$('[data-t]', o).forEach(b => b.onclick = () => { temp = b.dataset.t; upd(); });
  $('#o-oat', o).onclick = () => { oat = !oat; upd(); };
  $('#o-cancel', o).onclick = () => closeModal(o);
  $('#o-add', o).onclick = () => { closeModal(o); addToCart(pid, { temp, oat }); };
  upd();
}
/* Breakfast & Brunch: pick a topping (priced, from Inventory); the Waffle / French Toast / Pancake itself has no price */
function tapTopping(p) {
  if ((+p.stock || 0) <= 0) { toast(p.name + ' is out of stock'); return; }
  const tops = D().products.filter(t => t.topping);
  if (!tops.length) { toast('No toppings found. Add them in Inventory.'); return; }
  const avail = t => (+t.stock || 0) - qtyOfTop(t.id) > 0;
  let sel = (tops.find(avail) || {}).id || '';
  const o = openModal('<h3 class="opt-title">' + esc(p.name) + '</h3><div class="opt-sub">' + esc(catName(p.category)) + '</div>' +
    '<label class="opt-label">Topping</label><div class="opt-row">' +
    tops.map(t => '<button type="button" class="opt" data-top="' + t.id + '"' + (avail(t) ? '' : ' disabled') + '><span class="on-name">' + esc(t.name) + '</span><span class="on-price">' + (avail(t) ? peso(t.price) : 'Out of Stock') + '</span></button>').join('') + '</div>' +
    '<div class="opt-total"><span>Price</span><b id="o-total"></b></div>' +
    '<div class="actions"><button class="btn btn-ghost" id="o-cancel">Cancel</button><button class="btn btn-primary" id="o-add">Add to order</button></div>');
  const upd = () => {
    $$('[data-top]', o).forEach(b => b.classList.toggle('on', b.dataset.top === sel));
    $('#o-total', o).textContent = sel ? peso(lineUnit({ top: sel }, p)) : '—';
    $('#o-add', o).disabled = !sel;
  };
  $$('[data-top]', o).forEach(b => b.onclick = () => { sel = b.dataset.top; upd(); });
  $('#o-cancel', o).onclick = () => closeModal(o);
  $('#o-add', o).onclick = () => { closeModal(o); addToCart(p.id, { top: sel }); };
  upd();
}
function pgPOS(c) {
  c.innerHTML =
    '<div class="page-head"><h2>Sales (POS)</h2></div>' +
    '<div class="pos"><div>' +
      '<div class="toolbar"><input id="pos-q" class="grow" type="search" placeholder="Search product, SKU or scan barcode…" value="' + esc(posQ) + '" autocomplete="off"></div>' +
      '<div class="chips" id="pos-chips"></div><div class="grid" id="pos-grid"></div>' +
    '</div><aside class="cart" id="cart"></aside></div>' +
    '<button id="cart-fab"></button>';
  const q = $('#pos-q', c);
  q.oninput = () => { posQ = q.value; renderPosGrid(); };
  q.onkeydown = e => {
    if (e.key !== 'Enter') return;
    const v = q.value.trim().toLowerCase(); if (!v) return;
    const hit = D().products.find(p => p.barcode === v || p.sku.toLowerCase() === v);
    if (hit) { tapProduct(hit.id); q.value = ''; posQ = ''; renderPosGrid(); }
  };
  $('#cart-fab', c).onclick = () => $('#cart').classList.add('open');
  renderPosChips(); renderPosGrid(); renderCart();
}
function renderPosChips() {
  const onlyTop = k => { const ps = D().products.filter(p => p.category === k.id); return ps.length && ps.every(p => p.topping); };
  const cats = [{ id: 'all', name: 'All' }].concat(D().categories.filter(k => !onlyTop(k)));
  const box = $('#pos-chips'); if (!box) return;
  box.innerHTML = cats.map(k => '<button class="chip ' + (k.id === posCat ? 'on' : '') + '" data-c="' + k.id + '">' + esc(k.name) + '</button>').join('');
  $$('.chip', box).forEach(b => b.onclick = () => { posCat = b.dataset.c; renderPosChips(); renderPosGrid(); });
}
function renderPosGrid() {
  const g = $('#pos-grid'); if (!g) return;
  const q = posQ.trim().toLowerCase();
  const list = D().products.filter(p => !p.topping && (posCat === 'all' || p.category === posCat) &&
    (!q || (p.name + ' ' + p.sku + ' ' + p.barcode).toLowerCase().includes(q)));
  g.innerHTML = list.length ? list.map(p =>
    '<button class="pcard ' + (p.stock <= 0 ? 'out' : '') + '" data-id="' + p.id + '"><span class="pn">' + esc(p.name) + '</span><span class="pc">' + esc(catName(p.category)) + '</span><span class="pp">' + (p.hc ? 'Hot \u2022 Cold' : p.tp ? 'Choose a topping' : peso(p.price)) + '</span><span class="ps">' + (p.stock > 0 ? 'In Stock' : 'Out of Stock') + '</span></button>').join('')
    : '<div class="empty" style="grid-column:1/-1">No products found.</div>';
  $$('.pcard', g).forEach(b => b.onclick = () => tapProduct(b.dataset.id));
}
function renderCart() {
  const box = $('#cart'); if (!box) return;
  const lines = cart.map(l => ({ l, p: D().products.find(x => x.id === l.pid) })).filter(x => x.p && (!x.p.tp || prodById(x.l.top)));
  cart = lines.map(x => x.l);
  const wasOpen = box.classList.contains('open');
  box.innerHTML =
    '<button class="btn btn-ghost btn-sm cart-close" id="cart-close">Close ✕</button><h3>Current order</h3>' +
    '<div id="cart-lines">' + (lines.length ? lines.map(({ l, p }, ix) =>
      '<div class="line"><div class="ln">' + esc(p.name) + (l.temp ? '<span class="line-opt"> · ' + (l.temp === 'cold' ? '🧊 Cold' : '☕ Hot') + '</span>' : '') + (l.top ? '<span class="line-opt"> · ' + esc((prodById(l.top) || {}).name || '') + '</span>' : '') + (l.oat ? '<div class="small muted">+ Oat milk (' + peso(OAT_PRICE) + ')</div>' : '') + '<div class="small muted">' + peso(lineUnit(l, p)) + ' each</div></div><div class="lt">' + peso(lineUnit(l, p) * l.qty) + '</div>' +
      '<div class="qty"><button data-a="dec" data-i="' + ix + '">−</button><b>' + l.qty + '</b><button data-a="inc" data-i="' + ix + '">+</button></div>' +
      '<div style="text-align:right"><button class="qty rm" style="width:auto;padding:0 10px;height:28px;border-radius:8px;border:1px solid #e7c3bc;background:#fff;color:var(--danger);cursor:pointer" data-a="rm" data-i="' + ix + '">Remove</button></div></div>').join('')
      : '<div class="empty">Tap a product to add it.</div>') + '</div>' +
    '<div class="sum-row"><span>Subtotal</span><span id="c-sub"></span></div>' +
    '<div class="disc-box"><label for="disc-t">Discount</label>' +
      '<select id="disc-t"><option value="none">No discount</option><option value="custom">Enter discount amount (₱)</option><option value="pwd">PWD – 20% off</option><option value="senior">Senior Citizen – 20% off</option></select>' +
      '<label for="disc-i" id="disc-i-l" style="margin-top:8px" hidden>Apply discount to (1 item)</label><select id="disc-i" hidden>' + lines.map(({ l, p }) => '<option value="' + esc(lineKey(l)) + '">' + esc(p.name + lineTag(l)) + ' · ' + peso(lineUnit(l, p)) + '</option>').join('') + '</select>' +
      '<input id="disc-v" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Discount amount (₱)" hidden>' +
      '<div class="disc-note" id="disc-note" hidden></div></div>' +
    '<div class="sum-row disc" id="c-disc-row" hidden><span id="c-disc-label"></span><span id="c-disc"></span></div>' +
    '<div class="total-row"><span>Total</span><span id="c-total"></span></div>' +
    '<div class="row2"><div><label for="pay-m" style="margin-top:0">Payment</label><select id="pay-m"><option>Cash</option><option>E-wallet</option><option>Card</option></select></div>' +
    '<div id="tend-wrap"><label for="tend" style="margin-top:0">Cash received</label><input id="tend" type="number" inputmode="decimal" min="0" step="0.01"></div></div>' +
    '<div class="change" id="change"></div>' +
    '<div class="row2"><button class="btn btn-ghost" id="clear-cart"' + (lines.length ? '' : ' disabled') + '>Clear</button><button class="btn btn-primary" id="checkout"' + (lines.length ? '' : ' disabled') + '>Checkout</button></div>';
  if (wasOpen) box.classList.add('open');
  $('#cart-close', box).onclick = () => box.classList.remove('open');
  $$('[data-a]', box).forEach(b => b.onclick = () => {
    const l = cart[+b.dataset.i]; if (!l) return; const p = D().products.find(x => x.id === l.pid);
    if (b.dataset.a === 'inc') { const tp_ = l.top ? prodById(l.top) : null; if (qtyOf(l.pid) + 1 > p.stock) toast('Only ' + p.stock + ' in stock'); else if (tp_ && qtyOfTop(l.top) + 1 > (+tp_.stock || 0)) toast(tp_.name + ': only ' + tp_.stock + ' in stock'); else l.qty++; }
    if (b.dataset.a === 'dec') { l.qty--; if (l.qty <= 0) cart = cart.filter(x => x !== l); }
    if (b.dataset.a === 'rm') cart = cart.filter(x => x !== l);
    renderCart();
  });
  const pm = $('#pay-m', box), tend = $('#tend', box);
  const dt = $('#disc-t', box), dv = $('#disc-v', box), di = $('#disc-i', box);
  const upd = () => {
    const sub = discBase(), d = cartDiscount(), t = cartNet();
    $('#c-sub', box).textContent = peso(cartTotal());
    const showI = disc.type !== 'none' && lines.length > 0; discLine();
    di.hidden = !showI; $('#disc-i-l', box).hidden = !showI; if (showI) di.value = disc.line;
    dv.hidden = disc.type !== 'custom';
    $('#c-disc-row', box).hidden = !(d > 0);
    $('#c-disc-label', box).textContent = 'Discount (' + discLabel() + ') – 1 item';
    $('#c-disc', box).textContent = '−' + peso(d);
    $('#c-total', box).textContent = peso(t);
    const note = $('#disc-note', box), raw = parseFloat(disc.value);
    if (disc.type === 'custom' && sub > 0 && !isNaN(raw) && raw > sub) { note.textContent = 'Discount cannot exceed the price of the chosen item (' + peso(sub) + ').'; note.hidden = false; }
    else if (isIdDisc(disc.type) && disc.name && disc.id4) { note.textContent = 'Customer: ' + disc.name + ' · ID ending ' + disc.id4 + ' (tap to edit)'; note.hidden = false; }
    else note.hidden = true;
    const cash = pm.value === 'Cash';
    $('#tend-wrap', box).style.visibility = cash ? 'visible' : 'hidden';
    const r = parseFloat(tend.value);
    $('#change', box).textContent = cash && lines.length ? (isNaN(r) ? '' : r >= t ? 'Change: ' + peso(r - t) : 'Short by ' + peso(t - r)) : '';
    updFab();
  };
  pm.value = (renderCart.pm === 'GCash' ? 'E-wallet' : renderCart.pm) || 'Cash'; tend.value = renderCart.tend || '';
  dt.value = disc.type; dv.value = disc.value;
  pm.onchange = () => { renderCart.pm = pm.value; upd(); };
  tend.oninput = () => { renderCart.tend = tend.value; upd(); };
  di.onchange = () => { disc.line = di.value; upd(); };
  dt.onchange = () => {
    disc.type = dt.value; disc.name = ''; disc.id4 = '';
    if (disc.type !== 'custom') { disc.value = ''; dv.value = ''; }
    upd(); if (disc.type === 'custom') dv.focus();
    if (isIdDisc(disc.type)) askDiscDetails(disc.type, d => { disc.name = d.name; disc.id4 = d.id4; upd(); }, () => { disc.type = 'none'; dt.value = 'none'; upd(); });
  };
  $('#disc-note', box).onclick = () => { if (isIdDisc(disc.type) && disc.name) askDiscDetails(disc.type, d => { disc.name = d.name; disc.id4 = d.id4; upd(); }, () => {}); };
  dv.oninput = () => { disc.value = dv.value; upd(); };
  upd();
  $('#clear-cart', box).onclick = () => { cart = []; renderCart.tend = ''; disc = { type: 'none', value: '' }; renderCart(); };
  $('#checkout', box).onclick = () => checkout();
}
renderCart.pm = 'Cash'; renderCart.tend = '';

/* PWD / Senior Citizen discount: customer name + last 4 digits of the ID are required (and printed on the receipt) */
const isIdDisc = t => t === 'pwd' || t === 'senior';
function askDiscDetails(type, done, cancelled) {
  const o = openModal('<h3>🪪 ' + esc((DISCOUNTS[type] || {}).label || 'Discount') + ' customer</h3>' +
    '<div class="small muted">Enter the customer\u2019s details for this discount. They are printed on the receipt with a line for the customer\u2019s signature.</div>' +
    '<label for="dd-name">Customer name *</label><input id="dd-name" type="text" autocomplete="off" maxlength="80" placeholder="Full name of the customer" value="' + esc(disc.name || '') + '">' +
    '<label for="dd-id">Last 4 digits of ID *</label><input id="dd-id" type="text" inputmode="numeric" autocomplete="off" maxlength="4" placeholder="e.g. 1234" value="' + esc(disc.id4 || '') + '">' +
    '<div id="dd-err" class="error" hidden></div>' +
    '<div class="actions"><button class="btn btn-ghost" id="dd-cancel">Cancel</button><button class="btn btn-primary" id="dd-ok">Save</button></div>');
  const err = $('#dd-err', o);
  const submit = () => {
    const name = $('#dd-name', o).value.replace(/\s+/g, ' ').trim(), id4 = $('#dd-id', o).value.trim();
    if (!name) { err.textContent = 'Please enter the customer name.'; err.hidden = false; return; }
    if (!/^\d{4}$/.test(id4)) { err.textContent = 'Enter exactly 4 digits of the ID.'; err.hidden = false; return; }
    closeModal(o); done({ name, id4 });
  };
  $('#dd-id', o).oninput = e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); };
  $('#dd-cancel', o).onclick = () => { closeModal(o); cancelled && cancelled(); };
  $('#dd-ok', o).onclick = submit;
  $$('input', o).forEach(i => i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  setTimeout(() => { try { $('#dd-name', o).focus(); } catch (e) {} }, 50);
}

/* E-wallet / Card: ask for the reference code, app (or card) name and customer name before the payment is confirmed */
const isCashless = m => m === 'E-wallet' || m === 'Card' || m === 'GCash';
const EWALLETS = ['GCash', 'Maya', 'QR PH', 'Palawan Pay', 'Bank Transfer'];
function askPayDetails(method, total, done) {
  const card = method === 'Card';
  const o = openModal('<h3>' + (card ? '💳 Card payment' : '📱 E-wallet payment') + '</h3>' +
    '<div class="small muted">Enter the payment details to confirm this ' + peso(total) + ' payment.</div>' +
    '<label for="pd-ref">Reference code *</label><input id="pd-ref" type="text" autocomplete="off" autocapitalize="characters" maxlength="60" placeholder="' + (card ? 'Approval / reference no.' : 'e.g. transaction reference no.') + '">' +
    '<label for="pd-app">' + (card ? 'Card type / bank *' : 'E-wallet *') + '</label>' + (card
      ? '<input id="pd-app" type="text" autocomplete="off" maxlength="40" list="pd-apps" placeholder="e.g. Visa, Mastercard, BDO"><datalist id="pd-apps">' + ['Visa', 'Mastercard', 'JCB', 'Debit', 'Credit'].map(a => '<option value="' + a + '">').join('') + '</datalist>'
      : '<select id="pd-app"><option value="">Select e-wallet…</option>' + EWALLETS.map(a => '<option>' + a + '</option>').join('') + '</select>') +
    '<label for="pd-name">Customer name *</label><input id="pd-name" type="text" autocomplete="off" maxlength="80" placeholder="Full name of the customer">' +
    '<div id="pd-err" class="error" hidden></div>' +
    '<div class="actions"><button class="btn btn-ghost" id="pd-cancel">Cancel</button><button class="btn btn-primary" id="pd-ok">Confirm payment</button></div>');
  const v = id => $(id, o).value.replace(/\s+/g, ' ').trim(), err = $('#pd-err', o);
  const submit = () => {
    const ref = v('#pd-ref'), app = v('#pd-app'), name = v('#pd-name');
    const miss = !ref ? 'the reference code' : !app ? (card ? 'the card type / bank' : 'the e-wallet (choose one)') : !name ? 'the customer name' : '';
    if (miss) { err.textContent = 'Please enter ' + miss + '.'; err.hidden = false; return; }
    closeModal(o); done({ ref, app, name });
  };
  $('#pd-cancel', o).onclick = () => closeModal(o);
  $('#pd-ok', o).onclick = submit;
  $$('input', o).forEach(i => i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  setTimeout(() => { try { $('#pd-ref', o).focus(); } catch (e) {} }, 50);
}

function checkout(pay) {
  if (!cart.length) return;
  const subtotal = cartTotal(), method = $('#pay-m').value;
  if (disc.type !== 'none') discLine();
  if (disc.type === 'custom') {
    const v = parseFloat(disc.value);
    if (isNaN(v) || v <= 0) { toast('Enter the discount amount'); return; }
    if (v > discBase()) { toast('Discount cannot exceed the price of the chosen item'); return; }
  }
  if (isIdDisc(disc.type) && !(disc.name && /^\d{4}$/.test(disc.id4 || ''))) { askDiscDetails(disc.type, d => { disc.name = d.name; disc.id4 = d.id4; renderCart(); checkout(pay); }, () => {}); return; }
  const dAmt = cartDiscount(), total = cartNet();
  let tendered = null, change = 0;
  if (method === 'Cash') {
    tendered = parseFloat($('#tend').value);
    if (isNaN(tendered) && total === 0) tendered = 0;
    if (isNaN(tendered) || tendered < total) { toast('Cash received is less than the total'); return; }
    change = round2(tendered - total);
  }
  if (isCashless(method) && !pay) { askPayDetails(method, total, p => checkout(p)); return; }
  // re-validate stock
  for (const l of cart) { const p = D().products.find(x => x.id === l.pid); if (!p || p.stock < qtyOf(l.pid)) { toast('Not enough stock for ' + (p ? p.name : 'an item')); return; }
    if (l.top) { const t = prodById(l.top); if (!t || (+t.stock || 0) < qtyOfTop(l.top)) { toast('Not enough stock for ' + (t ? t.name : 'a topping')); return; } } }
  const items = cart.map(l => { const p = D().products.find(x => x.id === l.pid); p.stock -= l.qty; const tp_ = l.top ? prodById(l.top) : null; if (tp_) tp_.stock = (+tp_.stock || 0) - l.qty; const it = { pid: p.id, sku: p.sku, name: p.name + lineTag(l), price: lineUnit(l, p), cost: (p.cost || 0) + (tp_ ? (tp_.cost || 0) : 0), qty: l.qty }; if (tp_) it.top = tp_.id; if (l.temp) { it.temp = l.temp; it.oat = !!l.oat; } return it; });
  const ded = applyDeductions(cart);          // optional ingredient auto-deduction
  D().counters.receipt++;
  const sale = { id: Store.uid(), receiptNo: 'R-' + pad(D().counters.receipt, 6), date: new Date().toISOString(), items, deductions: ded.map(d => ({ iid: d.iid, amt: d.amt })), subtotal, discountType: dAmt > 0 ? disc.type : null, discountLabel: dAmt > 0 ? discLabel() : '', discountAmount: dAmt, total,
                 payment: method, tendered, change, staff: S.name, status: 'paid' };
  if (dAmt > 0) sale.discountItem = discItemName();
  if (dAmt > 0 && isIdDisc(disc.type)) { sale.discountName = disc.name; sale.discountId4 = disc.id4; }
  if (isCashless(method) && pay) { sale.payRef = pay.ref; sale.payApp = pay.app; sale.payName = pay.name; }
  D().sales.push(sale); Store.save();
  cart = []; renderCart.tend = ''; disc = { type: 'none', value: '' }; $('#cart').classList.remove('open');
  renderCart(); renderPosGrid();
  const o = openModal('<h3>✅ Sale complete</h3>' + receiptHTML(sale) + '<div class="actions"><button class="btn btn-ghost" id="print-now" title="Reprint receipt" aria-label="Reprint receipt">🖨 Reprint</button><button class="btn btn-primary" id="done">New order</button></div>');
  $('#done', o).onclick = () => closeModal(o);
  $('#print-now', o).onclick = () => printReceipts([sale]);
  if (PrintCfg.get().auto && isNative()) setTimeout(() => printReceipts([sale]), 300);
  const ranOut = ded.filter(d => { const g = D().ingredients.find(x => x.id === d.iid); return g && (+g.qty || 0) <= 0; });
  if (ranOut.length) toast('Ingredient out of stock: ' + ranOut.map(d => d.name).join(', '));
}
function receiptDisc(s) {
  const d = +s.discountAmount || 0; if (d <= 0) return '';
  return '<div class="sum-row"><span>Subtotal</span><span>' + peso(s.subtotal != null ? s.subtotal : s.total + d) + '</span></div>' +
         '<div class="sum-row disc"><span>Discount (' + esc(s.discountLabel || '') + ')</span><span>−' + peso(d) + '</span></div>' +
         (s.discountItem ? '<div class="small muted">Discount applied to 1 × ' + esc(s.discountItem) + '</div>' : '');
}
function receiptHTML(s) {
  return '<div class="small muted">' + esc(s.receiptNo) + ' · ' + fmtDT(s.date) + '<br>Served by: ' + esc(s.staff) + ' · ' + esc(s.payment) + '</div>' +
    '<div class="table-wrap" style="max-height:none;box-shadow:none;margin-top:8px"><table style="min-width:0"><thead><tr><th>Product</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Amount</th></tr></thead><tbody>' +
    s.items.map(i => '<tr><td>' + esc(i.name) + '</td><td class="num">' + i.qty + '</td><td class="num">' + peso(i.price) + '</td><td class="num">' + peso(i.price * i.qty) + '</td></tr>').join('') +
    '</tbody></table></div>' + receiptDisc(s) + '<div class="receipt-sum"><span>Total</span><span>' + peso(s.total) + '</span></div>' +
    (s.payment === 'Cash' ? '<div class="small muted">Cash: ' + peso(s.tendered) + ' · Change: ' + peso(s.change) + '</div>' : '') +
    (s.payRef ? '<div class="small muted">' + (s.payment === 'Card' ? 'Card' : 'Paid via') + ': ' + esc(s.payApp) + ' · Ref: ' + esc(s.payRef) + '<br>Customer: ' + esc(s.payName) + '</div>' : '') +
    (s.discountId4 ? '<div class="small muted" style="margin-top:8px">' + esc(s.discountLabel || 'Discount') + ' customer: <b>' + esc(s.discountName) + '</b><br>ID (last 4 digits): <b>' + esc(s.discountId4) + '</b></div><div class="sig-line" style="margin:34px 0 0;border-top:1px solid #555;text-align:center;font-size:12px;padding-top:2px">Customer signature</div>' : '');
}

/* ======================= RECEIPTS ======================= */
let rcQ = '', rcOpen = null, rcLimit = 50;
function pgReceipts(c) {
  c.innerHTML = '<div class="page-head"><h2>Receipts</h2></div>' +
    '<div class="toolbar"><input id="rc-q" class="grow" type="search" placeholder="Search receipt no., product, staff, date, status…" value="' + esc(rcQ) + '" autocomplete="off"></div>' +
    '<div class="toolbar rc-tools"><label class="check" style="margin:0"><input type="checkbox" id="rc-all"> Select all</label><span class="grow"></span><button class="btn btn-danger" id="rc-del" hidden>Delete selected</button><button class="btn btn-ghost" id="rc-print" title="Print" aria-label="Print" disabled>🖨</button><button class="btn btn-primary" id="rc-pdf" title="Download PDF" aria-label="Download PDF" disabled>' + ICONS.dl + '</button></div><div id="rc-list"></div>';
  const q = $('#rc-q', c);
  q.oninput = () => { rcQ = q.value; rcLimit = 50; renderReceipts(); };
  $('#rc-all', c).onchange = e => { rcFiltered().forEach(s => e.target.checked ? rcSel.add(s.id) : rcSel.delete(s.id)); renderReceipts(); };
  $('#rc-print', c).onclick = () => printReceipts(D().sales.filter(s => rcSel.has(s.id)));
  $('#rc-pdf', c).onclick = () => pdfReceipts(D().sales.filter(s => rcSel.has(s.id)));
  $('#rc-del', c).onclick = async () => {
    const n = rcSel.size; if (!n) return;
    if (!await confirmBox('Delete ' + n + ' receipt' + (n > 1 ? 's' : '') + '?', 'This permanently removes the selected receipt' + (n > 1 ? 's' : '') + ' and ' + (n > 1 ? 'their sales' : 'its sale') + ' from Reports and the Dashboard. Stock is <b>not</b> returned (use Refund for that). This cannot be undone.', 'Delete', true)) return;
    D().sales = D().sales.filter(s => !rcSel.has(s.id)); if (rcOpen && rcSel.has(rcOpen)) rcOpen = null; rcSel.clear(); Store.save(); toast('Deleted'); renderReceipts();
  };
  renderReceipts();
}
let rcSel = new Set();
function rcFiltered() {
  const q = rcQ.trim().toLowerCase();
  return D().sales.slice().sort((a, b) => new Date(b.date) - new Date(a.date))
    .filter(s => !q || [s.receiptNo, s.staff, s.status, s.payment, s.payRef, s.payApp, s.payName, s.discountName, s.discountId4, fmtDT(s.date), dKey(s.date), s.items.map(i => i.name + ' ' + i.sku).join(' ')].join(' ').toLowerCase().includes(q));
}
function updRcTools() {
  const p = $('#rc-print'), d = $('#rc-pdf'), all = $('#rc-all'); if (!p) return;
  const n = rcSel.size; p.disabled = d.disabled = n === 0;
  const dl = $('#rc-del'); if (dl) { dl.hidden = n === 0; dl.textContent = n ? 'Delete selected (' + n + ')' : 'Delete selected'; }
  p.textContent = '🖨'; d.innerHTML = ICONS.dl;
  const f = rcFiltered(); all.checked = f.length > 0 && f.every(s => rcSel.has(s.id));
}
function renderReceipts() {
  const box = $('#rc-list'); if (!box) return;
  const all = rcFiltered();
  { const have = new Set(D().sales.map(x => x.id)); rcSel.forEach(i => { if (!have.has(i)) rcSel.delete(i); }); }
  if (!all.length) { box.innerHTML = '<div class="card empty">No receipts found.</div>'; updRcTools(); return; }
  box.innerHTML = all.slice(0, rcLimit).map(s => {
    const open = rcOpen === s.id;
    const badge = '<span class="badge ' + (s.status === 'refunded' ? 'refunded' : 'paid') + '">' + (s.status === 'refunded' ? 'Refunded' : 'Paid') + '</span>';
    return '<div class="rc ' + (open ? 'open' : '') + '" data-id="' + s.id + '"><div class="rc-top"><label class="rc-chk"><input type="checkbox" data-rsel="' + s.id + '" ' + (rcSel.has(s.id) ? 'checked' : '') + ' aria-label="Select receipt"></label><div class="rc-head" data-open="' + s.id + '"><div><div class="no">' + esc(s.receiptNo) + '</div><div class="meta">' + fmtDT(s.date) + ' · ' + esc(s.staff) + ' · ' + s.items.reduce((a, i) => a + i.qty, 0) + ' item(s)</div></div><div style="text-align:right"><b>' + peso(s.total) + '</b><div>' + badge + '</div></div></div></div>' +
      (open ? '<div class="rc-body">' + receiptHTML(s) +
        (s.status === 'refunded' ? '<div class="small muted">Refunded ' + fmtDT(s.refundedAt) + ' by ' + esc(s.refundedBy || '') + '</div>' : '') +
        '<div class="rc-actions"><button class="btn btn-ghost" data-back="1">← Back</button><button class="btn btn-ghost" data-rprint="' + s.id + '" title="Reprint receipt" aria-label="Reprint receipt">🖨 Reprint</button><button class="btn btn-ghost" data-rpdf="' + s.id + '" title="Download PDF" aria-label="Download PDF">' + ICONS.dl + '</button><button class="btn btn-danger" data-refund="' + s.id + '"' + (s.status === 'refunded' ? ' disabled' : '') + '>Refund</button></div></div>' : '') + '</div>';
  }).join('') + (all.length > rcLimit ? '<button class="btn btn-ghost btn-block" id="rc-more">Show more (' + (all.length - rcLimit) + ' remaining)</button>' : '');
  $$('[data-open]', box).forEach(h => h.onclick = () => { rcOpen = h.dataset.open; renderReceipts(); });
  $$('[data-back]', box).forEach(b => b.onclick = () => { rcOpen = null; renderReceipts(); });
  $$('[data-refund]', box).forEach(b => b.onclick = () => refund(b.dataset.refund));
  $$('[data-rsel]', box).forEach(cb => cb.onchange = () => { cb.checked ? rcSel.add(cb.dataset.rsel) : rcSel.delete(cb.dataset.rsel); updRcTools(); });
  $$('[data-rprint]', box).forEach(b => b.onclick = () => printReceipts(D().sales.filter(s => s.id === b.dataset.rprint)));
  $$('[data-rpdf]', box).forEach(b => b.onclick = () => pdfReceipts(D().sales.filter(s => s.id === b.dataset.rpdf)));
  updRcTools();
  const more = $('#rc-more'); if (more) more.onclick = () => { rcLimit += 50; renderReceipts(); };
}
async function refund(id) {
  const s = D().sales.find(x => x.id === id); if (!s || s.status === 'refunded') return;
  const ok = await confirmBox('Refund ' + s.receiptNo + '?', 'This refunds <b>' + peso(s.total) + '</b>, returns the items to stock' + (s.deductions && s.deductions.length ? ' (and the auto-deducted ingredients)' : '') + ' and removes the sale from reports and the dashboard.', 'Refund', true);
  if (!ok) return;
  s.items.forEach(i => { const p = D().products.find(x => x.id === i.pid); if (p) p.stock = (+p.stock || 0) + i.qty; if (i.top) { const t = D().products.find(x => x.id === i.top); if (t) t.stock = (+t.stock || 0) + i.qty; } });
  (s.deductions || []).forEach(d => { const g = D().ingredients.find(x => x.id === d.iid); if (g) g.qty = round3((+g.qty || 0) + d.amt); });
  s.status = 'refunded'; s.refundedAt = new Date().toISOString(); s.refundedBy = S.name;
  Store.save(); toast('Receipt refunded'); renderReceipts();
}

/* ======================= INVENTORY ======================= */
let invQ = '', invCat = 'all', invSel = new Set();
function pgInventory(c) {
  c.innerHTML = '<div class="page-head"><h2>Inventory</h2><div class="toolbar" style="margin:0"><button class="btn btn-ghost" id="inv-print" title="Print" aria-label="Print">🖨</button><button class="btn btn-ghost" id="inv-pdf" title="Download PDF" aria-label="Download PDF">' + ICONS.dl + '</button><button class="btn btn-danger" id="inv-del" hidden>Delete selected</button><button class="btn btn-ghost" id="inv-import" title="Import Excel" aria-label="Import Excel">' + ICONS.up + '</button><button class="btn btn-primary" id="inv-add">+ Add product</button></div></div>' +
    '<div class="toolbar"><input id="inv-q" class="grow" type="search" placeholder="Search name, SKU, barcode, ingredients…" value="' + esc(invQ) + '" autocomplete="off"></div>' +
    '<div class="chips" id="inv-chips"></div><div class="table-wrap" id="inv-table"></div>';
  $('#inv-q', c).oninput = e => { invQ = e.target.value; renderInv(); };
  $('#inv-add', c).onclick = () => productForm();
  $('#inv-import', c).onclick = () => importProductsModal(renderInv);
  $('#inv-print', c).onclick = () => exportInv('print');
  $('#inv-pdf', c).onclick = () => exportInv('pdf');
  $('#inv-del', c).onclick = async () => {
    const n = invSel.size; if (!n) return;
    if (!await confirmBox('Delete ' + n + ' product' + (n > 1 ? 's' : '') + '?', 'This cannot be undone. Past receipts are kept.', 'Delete', true)) return;
    D().products = D().products.filter(p => !invSel.has(p.id)); invSel.clear(); Store.save(); toast('Deleted'); renderInv();
  };
  renderInv();
}
function invFiltered() {
  const q = invQ.trim().toLowerCase();
  return D().products.filter(p => (invCat === 'all' || p.category === invCat) &&
    (!q || [p.name, p.sku, p.barcode, p.description, catName(p.category), p.allergens.join(' ')].join(' ').toLowerCase().includes(q)));
}
function renderInv() {
  const chips = $('#inv-chips'); if (!chips) return;
  if (invCat !== 'all' && !D().categories.some(k => k.id === invCat)) invCat = 'all';
  chips.innerHTML = [{ id: 'all', name: 'All' }].concat(D().categories).map(k => '<button class="chip ' + (k.id === invCat ? 'on' : '') + '" data-c="' + k.id + '">' + esc(k.name) + '</button>').join('');
  $$('.chip', chips).forEach(b => b.onclick = () => { invCat = b.dataset.c; renderInv(); });
  const list = invFiltered();
  const ids = new Set(D().products.map(p => p.id)); invSel.forEach(i => { if (!ids.has(i)) invSel.delete(i); });
  const allOn = list.length && list.every(p => invSel.has(p.id));
  $('#inv-table').innerHTML = '<table><thead><tr><th><input type="checkbox" id="inv-all" ' + (allOn ? 'checked' : '') + ' aria-label="Select all"></th><th>#</th><th>SKU</th><th>Barcode</th><th>Product Name</th><th>Description</th><th>Allergens</th><th class="num">Price</th><th class="num">Stock</th><th>Modification</th></tr></thead><tbody>' +
    (list.length ? list.map((p, i) =>
      '<tr><td><input type="checkbox" data-sel="' + p.id + '" ' + (invSel.has(p.id) ? 'checked' : '') + '></td><td>' + (i + 1) + '</td><td class="nowrap">' + esc(p.sku) + '</td>' +
      '<td class="bc">' + barcodeSVG(p.barcode) + esc(p.barcode) + '</td>' +
      '<td><b>' + esc(p.name) + '</b><div class="small muted">' + esc(catName(p.category)) + '</div></td><td class="desc">' + esc(p.description) + '</td>' +
      '<td>' + (p.allergens.length ? p.allergens.map(a => '<span class="tag">' + esc(a) + '</span>').join('') : '<span class="tag none">None detected</span>') + '</td>' +
      '<td class="num">' + (p.hc ? peso(p.priceHot) + ' hot<br>' + peso(p.priceCold) + ' cold' : p.tp ? '<span class="muted small">Priced by topping</span>' : peso(p.price)) + '</td><td class="num">' + (+p.stock || 0) + '</td>' +
      '<td class="nowrap"><button class="btn btn-ghost btn-sm" data-edit="' + p.id + '">Edit</button> <button class="btn btn-danger btn-sm" data-del="' + p.id + '"' + (invSel.has(p.id) ? '' : ' hidden') + '>Delete</button></td></tr>').join('')
      : '<tr><td colspan="10" class="empty">No products found.</td></tr>') + '</tbody></table>';
  const t = $('#inv-table');
  $('#inv-all', t).onchange = e => { list.forEach(p => e.target.checked ? invSel.add(p.id) : invSel.delete(p.id)); renderInv(); };
  $$('[data-sel]', t).forEach(cb => cb.onchange = () => { cb.checked ? invSel.add(cb.dataset.sel) : invSel.delete(cb.dataset.sel); const rb = cb.closest('tr').querySelector('[data-del]'); if (rb) rb.hidden = !cb.checked; updInvDel(); });
  $$('[data-edit]', t).forEach(b => b.onclick = () => productForm(b.dataset.edit));
  $$('[data-del]', t).forEach(b => b.onclick = async () => {
    const p = D().products.find(x => x.id === b.dataset.del);
    if (!await confirmBox('Delete product?', 'Delete <b>' + esc(p.name) + '</b>? This cannot be undone.', 'Delete', true)) return;
    D().products = D().products.filter(x => x.id !== p.id); invSel.delete(p.id); Store.save(); toast('Product deleted'); renderInv();
  });
  updInvDel();
}
function updInvDel() {
  const b = $('#inv-del'); if (!b) return;
  b.hidden = invSel.size === 0; b.textContent = invSel.size ? 'Delete selected (' + invSel.size + ')' : 'Delete selected';
}
function productForm(id) {
  const p = id ? D().products.find(x => x.id === id) : null;
  if (!D().categories.length) { toast('Create a category first'); return; }
  let n = D().counters.product + 1;
  const used = new Set(D().products.map(x => x.sku.toLowerCase()));
  while (used.has(('BUT-' + pad(n, 4)).toLowerCase())) n++;
  const sku = p ? p.sku : 'BUT-' + pad(n, 4);
  const o = openModal('<h3>' + (p ? 'Edit product' : 'Add product') + '</h3><div class="form-grid">' +
    '<div class="full"><label for="f-name">Product name *</label><input id="f-name" type="text" maxlength="60" value="' + esc(p ? p.name : '') + '"></div>' +
    '<div><label for="f-cat">Category *</label><select id="f-cat">' + D().categories.map(k => '<option value="' + k.id + '"' + (p && p.category === k.id ? ' selected' : '') + '>' + esc(k.name) + '</option>').join('') + '</select></div>' +
    '<div><label for="f-sku">SKU *</label><input id="f-sku" type="text" maxlength="24" value="' + esc(sku) + '"></div>' +
    '<div id="f-pw"><label for="f-price">Price (₱) *</label><input id="f-price" type="number" inputmode="decimal" min="0" step="0.01" value="' + (p ? p.price : '') + '"></div>' +
    '<div class="full"><label class="check"><input type="checkbox" id="f-hc"' + (p && p.hc ? ' checked' : '') + '> Premium coffee: let the cashier choose Hot or Cold (different prices) and add Oat milk (+' + peso(OAT_PRICE) + ')</label></div>' +
    '<div class="full"><label class="check"><input type="checkbox" id="f-tp"' + (p && p.tp ? ' checked' : '') + '> Breakfast &amp; Brunch (Waffle, French Toast, Pancake): the cashier chooses a topping and the price comes only from the topping</label></div>' +
    '<div class="full"><label class="check"><input type="checkbox" id="f-top"' + (p && p.topping ? ' checked' : '') + '> Topping item: priced here, offered inside Breakfast &amp; Brunch products (hidden from the POS grid)</label></div>' +
    '<div class="hc-fields" hidden><label for="f-hot">Hot price (₱) *</label><input id="f-hot" type="number" inputmode="decimal" min="0" step="0.01" value="' + (p && p.hc ? p.priceHot : '') + '"></div>' +
    '<div class="hc-fields" hidden><label for="f-cold">Cold price (₱) *</label><input id="f-cold" type="number" inputmode="decimal" min="0" step="0.01" value="' + (p && p.hc ? p.priceCold : '') + '"></div>' +
    '<div><label for="f-cost">Cost (₱) <span class="muted small">for profit</span></label><input id="f-cost" type="number" inputmode="decimal" min="0" step="0.01" value="' + (p ? (p.cost || 0) : 0) + '"></div>' +
    '<div><label for="f-stock">Stock <span class="muted small">optional</span></label><input id="f-stock" type="number" inputmode="numeric" min="0" step="1" placeholder="0" value="' + (p ? p.stock : '') + '"></div>' +
    '<div><label>Barcode (auto)</label><input type="text" value="' + (p ? esc(p.barcode) : 'Assigned on save') + '" disabled></div>' +
    '<div class="full"><label for="f-desc">Description / ingredients</label><textarea id="f-desc" placeholder="e.g. Espresso, steamed milk, caramel syrup">' + esc(p ? p.description : '') + '</textarea></div>' +
    '<div class="full"><label>Allergens (auto-detected)</label><div class="allergen-preview" id="f-all"></div></div></div>' +
    '<div id="f-err" class="error" hidden></div><div class="actions"><button class="btn btn-ghost" id="f-cancel">Cancel</button><button class="btn btn-primary" id="f-save">Save</button></div>', 'wide');
  const prev = () => { const a = detectAllergens($('#f-desc', o).value); $('#f-all', o).innerHTML = a.length ? a.map(x => '<span class="tag">' + esc(x) + '</span>').join('') : '<span class="tag none">None detected</span>'; };
  $('#f-desc', o).oninput = prev; prev();
  const hcSync = src => {
    const hcE = $('#f-hc', o), tpE = $('#f-tp', o), tnE = $('#f-top', o);
    if (src && src.checked) [hcE, tpE, tnE].forEach(x => { if (x !== src) x.checked = false; });
    $$('.hc-fields', o).forEach(e => e.hidden = !hcE.checked); $('#f-pw', o).hidden = hcE.checked || tpE.checked;
  };
  ['#f-hc', '#f-tp', '#f-top'].forEach(s => { const e = $(s, o); e.onchange = () => hcSync(e); }); hcSync();
  $('#f-cancel', o).onclick = () => closeModal(o);
  $('#f-save', o).onclick = () => {
    const name = $('#f-name', o).value.trim(), skuV = $('#f-sku', o).value.trim(), price = parseFloat($('#f-price', o).value),
          cost = parseFloat($('#f-cost', o).value) || 0, stock = $('#f-stock', o).value.trim() === '' ? 0 : parseInt($('#f-stock', o).value, 10), desc = $('#f-desc', o).value.trim(), cat = $('#f-cat', o).value;
    const err = m => { const e = $('#f-err', o); e.textContent = m; e.hidden = false; };
    if (!name) return err('Product name is required.');
    if (!skuV) return err('SKU is required.');
    if (D().products.some(x => x.sku.toLowerCase() === skuV.toLowerCase() && (!p || x.id !== p.id))) return err('That SKU already exists.');
    const hc = $('#f-hc', o).checked, tp = $('#f-tp', o).checked, topping = $('#f-top', o).checked, hot = parseFloat($('#f-hot', o).value), cold = parseFloat($('#f-cold', o).value);
    if (hc) { if (isNaN(hot) || hot < 0) return err('Enter a valid hot price.'); if (isNaN(cold) || cold < 0) return err('Enter a valid cold price.'); }
    else if (!tp && (isNaN(price) || price < 0)) return err('Enter a valid price.');
    if (isNaN(stock) || stock < 0) return err('Enter a valid stock quantity.');
    const data = { name, sku: skuV, price: hc ? hot : tp ? 0 : price, cost, stock, description: desc, category: cat, allergens: detectAllergens(desc), hc, tp, topping, priceHot: hc ? hot : undefined, priceCold: hc ? cold : undefined };
    if (p) Object.assign(p, data);
    else {
      let seq = D().counters.product + 1, bc = ean13(seq);
      while (D().products.some(x => x.barcode === bc)) { seq++; bc = ean13(seq); }
      D().counters.product = seq;
      D().products.push(Object.assign({ id: 'p' + Store.uid(), barcode: bc }, data));
    }
    Store.save(); closeModal(o); toast(p ? 'Product updated' : 'Product added'); renderInv();
  };
}

/* ======================= CATEGORIES ======================= */
let catQ = '', catSel = new Set();
function pgCategories(c) {
  c.innerHTML = '<div class="page-head"><h2>Categories</h2><div class="toolbar" style="margin:0"><button class="btn btn-danger" id="cat-del" hidden>Delete selected</button><button class="btn btn-primary" id="cat-add">+ Add category</button></div></div>' +
    '<div class="toolbar"><input id="cat-q" class="grow" type="search" placeholder="Search categories…" value="' + esc(catQ) + '" autocomplete="off"></div><div class="table-wrap" id="cat-table"></div>';
  $('#cat-q', c).oninput = e => { catQ = e.target.value; renderCats(); };
  $('#cat-add', c).onclick = () => catForm();
  $('#cat-del', c).onclick = async () => {
    const ks = D().categories.filter(k => catSel.has(k.id)); if (!ks.length) return;
    const inUse = k => D().products.some(p => p.category === k.id), free = ks.filter(k => !inUse(k)), used = ks.filter(inUse);
    if (!free.length) { await confirmBox('Cannot delete', 'The selected categor' + (used.length > 1 ? 'ies still have' : 'y still has') + ' products. Move or delete those products first.', 'OK'); return; }
    const note = (used.length ? '<b>' + used.length + '</b> selected categor' + (used.length > 1 ? 'ies have' : 'y has') + ' products and will be kept. ' : '') + 'This cannot be undone.';
    if (!await confirmBox('Delete ' + free.length + ' categor' + (free.length > 1 ? 'ies' : 'y') + '?', note, 'Delete', true)) return;
    const gone = new Set(free.map(k => k.id)); D().categories = D().categories.filter(k => !gone.has(k.id)); gone.forEach(i => catSel.delete(i)); Store.save(); toast('Deleted'); renderCats();
  };
  renderCats();
}
function renderCats() {
  const q = catQ.trim().toLowerCase();
  const list = D().categories.filter(k => !q || k.name.toLowerCase().includes(q));
  const have = new Set(D().categories.map(k => k.id)); catSel.forEach(i => { if (!have.has(i)) catSel.delete(i); });
  const allOn = list.length && list.every(k => catSel.has(k.id));
  $('#cat-table').innerHTML = '<table style="min-width:420px"><thead><tr><th><input type="checkbox" id="cat-all" ' + (allOn ? 'checked' : '') + ' aria-label="Select all"></th><th>#</th><th>Category</th><th class="num">Products</th><th>Modification</th></tr></thead><tbody>' +
    (list.length ? list.map((k, i) => '<tr><td><input type="checkbox" data-csel="' + k.id + '" ' + (catSel.has(k.id) ? 'checked' : '') + '></td><td>' + (i + 1) + '</td><td><b>' + esc(k.name) + '</b></td><td class="num">' + D().products.filter(p => p.category === k.id).length + '</td><td class="nowrap"><button class="btn btn-ghost btn-sm" data-e="' + k.id + '">Edit</button> <button class="btn btn-danger btn-sm" data-d="' + k.id + '"' + (catSel.has(k.id) ? '' : ' hidden') + '>Delete</button></td></tr>').join('')
      : '<tr><td colspan="5" class="empty">No categories found.</td></tr>') + '</tbody></table>';
  const ct = $('#cat-table');
  $('#cat-all', ct).onchange = e => { list.forEach(k => e.target.checked ? catSel.add(k.id) : catSel.delete(k.id)); renderCats(); };
  $$('[data-csel]', ct).forEach(cb => cb.onchange = () => { cb.checked ? catSel.add(cb.dataset.csel) : catSel.delete(cb.dataset.csel); const rb = cb.closest('tr').querySelector('[data-d]'); if (rb) rb.hidden = !cb.checked; updCatDel(); });
  updCatDel();
  $$('[data-e]', $('#cat-table')).forEach(b => b.onclick = () => catForm(b.dataset.e));
  $$('[data-d]', $('#cat-table')).forEach(b => b.onclick = async () => {
    const k = D().categories.find(x => x.id === b.dataset.d), n = D().products.filter(p => p.category === k.id).length;
    if (n) { await confirmBox('Cannot delete', '<b>' + esc(k.name) + '</b> still has ' + n + ' product(s). Move or delete them first.', 'OK'); return; }
    if (!await confirmBox('Delete category?', 'Delete <b>' + esc(k.name) + '</b>?', 'Delete', true)) return;
    D().categories = D().categories.filter(x => x.id !== k.id); catSel.delete(k.id); Store.save(); toast('Category deleted'); renderCats();
  });
}
function updCatDel() {
  const b = $('#cat-del'); if (!b) return;
  b.hidden = catSel.size === 0; b.textContent = catSel.size ? 'Delete selected (' + catSel.size + ')' : 'Delete selected';
}
function catForm(id) {
  const k = id ? D().categories.find(x => x.id === id) : null;
  const o = openModal('<h3>' + (k ? 'Edit category' : 'Add category') + '</h3><label for="k-name">Category name</label><input id="k-name" type="text" maxlength="30" value="' + esc(k ? k.name : '') + '"><div id="k-err" class="error" hidden></div><div class="actions"><button class="btn btn-ghost" id="k-cancel">Cancel</button><button class="btn btn-primary" id="k-save">Save</button></div>');
  setTimeout(() => $('#k-name', o).focus(), 50);
  $('#k-cancel', o).onclick = () => closeModal(o);
  const save = () => {
    const v = $('#k-name', o).value.trim(), e = $('#k-err', o);
    if (!v) { e.textContent = 'Name is required.'; e.hidden = false; return; }
    if (D().categories.some(x => x.name.toLowerCase() === v.toLowerCase() && (!k || x.id !== k.id))) { e.textContent = 'That category already exists.'; e.hidden = false; return; }
    if (k) k.name = v; else D().categories.push({ id: 'c-' + Store.uid(), name: v });
    Store.save(); closeModal(o); toast('Category saved'); renderCats();
  };
  $('#k-save', o).onclick = save; $('#k-name', o).onkeydown = e => { if (e.key === 'Enter') save(); };
}

/* ======================= ACCOUNTS ======================= */
let accQ = '';
function pgAccounts(c) {
  c.innerHTML = '<div class="page-head"><h2>Staff Accounts</h2><div class="toolbar" style="margin:0"><button class="btn btn-ghost" id="acc-print" title="Print" aria-label="Print">🖨</button><button class="btn btn-primary" id="acc-pdf" title="Download PDF" aria-label="Download PDF">' + ICONS.dl + '</button></div></div><div class="toolbar"><input id="acc-q" class="grow" type="search" placeholder="Search staff name or date…" value="' + esc(accQ) + '" autocomplete="off"></div><div class="table-wrap" id="acc-table"></div>';
  $('#acc-q', c).oninput = e => { accQ = e.target.value; renderAcc(); };
  $('#acc-print', c).onclick = () => exportAcc('print');
  $('#acc-pdf', c).onclick = () => exportAcc('pdf');
  renderAcc();
}
function accFiltered() {
  const q = accQ.trim().toLowerCase();
  return D().sessions.slice().sort((a, b) => new Date(b.timeIn) - new Date(a.timeIn))
    .filter(s => !q || (s.name + ' ' + fmtDT(s.timeIn) + ' ' + fmtDT(s.timeOut) + ' ' + dKey(s.timeIn)).toLowerCase().includes(q));
}
function renderAcc() {
  const list = accFiltered();
  $('#acc-table').innerHTML = '<table style="min-width:520px"><thead><tr><th>Time in</th><th>Time out</th><th>Staff Name</th></tr></thead><tbody>' +
    (list.length ? list.map(s => '<tr><td>' + fmtDT(s.timeIn) + '</td><td>' + (s.timeOut ? fmtDT(s.timeOut) + (s.auto ? ' <span class="small muted">(app closed)</span>' : '') : '<span class="badge paid">Active</span>') + '</td><td>' + esc(s.name) + '</td></tr>').join('')
      : '<tr><td colspan="3" class="empty">No staff logins recorded yet.</td></tr>') + '</tbody></table>';
}

/* ======================= REPORTS ======================= */
let rp = { q: '', from: '', to: '', period: 'all', sel: new Set() };
function reportRows() {
  const rows = [];
  activeSales().forEach(s => {
    const sub = s.items.reduce((a, i) => a + i.price * i.qty, 0), dAmt = +s.discountAmount || 0;
    s.items.forEach((i, idx) => {
      const share = sub > 0 ? dAmt * (i.price * i.qty) / sub : 0;     // discount spread over the order's lines
      rows.push({ key: s.id + ':' + idx, date: s.date, sku: i.sku, name: i.name, qty: i.qty, price: i.price, disc: share,
                  profit: (i.price - (i.cost || 0)) * i.qty - share, staff: s.staff });
    });
  });
  rows.sort((a, b) => new Date(b.date) - new Date(a.date));
  const q = rp.q.trim().toLowerCase();
  return rows.filter(r => {
    const k = dKey(r.date);
    if (rp.from && k < rp.from) return false;
    if (rp.to && k > rp.to) return false;
    return !q || (r.sku + ' ' + r.name + ' ' + r.staff + ' ' + k + ' ' + fmtDT(r.date)).toLowerCase().includes(q);
  });
}
function pgReports(c) {
  c.innerHTML = '<div class="page-head"><h2>Reports</h2><button class="btn btn-accent" id="rp-dl" title="Download Excel" aria-label="Download Excel">' + ICONS.dl + '</button></div>' +
    '<div class="toolbar"><input id="rp-q" class="grow" type="search" placeholder="Search SKU, product, staff…" value="' + esc(rp.q) + '" autocomplete="off"></div>' +
    '<div class="card"><div class="chips" id="rp-chips" style="margin-bottom:6px"></div><div class="row2"><div><label for="rp-from" style="margin-top:0">From</label><input id="rp-from" type="date" value="' + rp.from + '"></div><div><label for="rp-to" style="margin-top:0">To</label><input id="rp-to" type="date" value="' + rp.to + '"></div></div></div>' +
    '<div class="cards" id="rp-sum"></div><div class="table-wrap" id="rp-table"></div>';
  $('#rp-q', c).oninput = e => { rp.q = e.target.value; renderReports(); };
  const dateChange = () => { rp.from = $('#rp-from').value; rp.to = $('#rp-to').value; rp.period = 'custom'; rp.sel.clear(); renderReports(); };
  $('#rp-from', c).onchange = dateChange; $('#rp-to', c).onchange = dateChange;
  $('#rp-dl', c).onclick = downloadReport;
  renderReports();
}
function renderReports() {
  const chips = $('#rp-chips'); if (!chips) return;
  const P = [['all', 'All'], ['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['quarterly', 'Quarterly'], ['annual', 'Annual']];
  chips.innerHTML = P.map(([k, l]) => '<button class="chip ' + (rp.period === k ? 'on' : '') + '" data-p="' + k + '">' + l + '</button>').join('');
  $$('.chip', chips).forEach(b => b.onclick = () => {
    rp.period = b.dataset.p; const r = periodRange(rp.period); rp.from = r[0]; rp.to = r[1]; rp.sel.clear();
    $('#rp-from').value = rp.from; $('#rp-to').value = rp.to; renderReports();
  });
  const rows = reportRows();
  const keys = new Set(rows.map(r => r.key)); rp.sel.forEach(k => { if (!keys.has(k)) rp.sel.delete(k); });
  const tq = rows.reduce((a, r) => a + r.qty, 0), tp = rows.reduce((a, r) => a + r.profit, 0), ts = rows.reduce((a, r) => a + r.price * r.qty, 0), td = rows.reduce((a, r) => a + r.disc, 0);
  $('#rp-sum').innerHTML = '<div class="card stat"><div class="k">Units sold</div><div class="v">' + tq.toLocaleString() + '</div></div><div class="card stat"><div class="k">Gross sales</div><div class="v">' + peso(ts) + '</div></div><div class="card stat"><div class="k">Discounts given</div><div class="v">' + peso(td) + '</div></div><div class="card stat"><div class="k">Total profit</div><div class="v">' + peso(tp) + '</div></div>';
  const allOn = rows.length && rows.every(r => rp.sel.has(r.key));
  $('#rp-table').innerHTML = '<table><thead><tr><th><input type="checkbox" id="rp-all" ' + (allOn ? 'checked' : '') + ' aria-label="Select all"></th><th>Date</th><th>SKU</th><th>Product Sold</th><th class="num">Qty Sold</th><th class="num">Price per Product</th><th class="num">Discount</th><th class="num">Total Profit</th><th>Sold By</th></tr></thead><tbody>' +
    (rows.length ? rows.map(r => '<tr><td><input type="checkbox" data-k="' + r.key + '" ' + (rp.sel.has(r.key) ? 'checked' : '') + '></td><td class="nowrap">' + fmtDT(r.date) + '</td><td class="nowrap">' + esc(r.sku) + '</td><td>' + esc(r.name) + '</td><td class="num">' + r.qty + '</td><td class="num">' + peso(r.price) + '</td><td class="num">' + (r.disc > 0 ? '−' + peso(r.disc) : '—') + '</td><td class="num">' + peso(r.profit) + '</td><td>' + esc(r.staff) + '</td></tr>').join('')
      : '<tr><td colspan="9" class="empty">No sales in this range.</td></tr>') + '</tbody></table>';
  const t = $('#rp-table');
  $('#rp-all', t).onchange = e => { rows.forEach(r => e.target.checked ? rp.sel.add(r.key) : rp.sel.delete(r.key)); renderReports(); };
  $$('[data-k]', t).forEach(cb => cb.onchange = () => { cb.checked ? rp.sel.add(cb.dataset.k) : rp.sel.delete(cb.dataset.k); updDl(); });
  updDl();
}
function updDl() { const b = $('#rp-dl'); if (b) { b.innerHTML = ICONS.dl; b.title = b.ariaLabel = rp.sel.size ? 'Download selected (' + rp.sel.size + ')' : 'Download Excel'; } }
async function downloadReport() {
  let rows = reportRows();
  if (rp.sel.size) rows = rows.filter(r => rp.sel.has(r.key));
  if (!rows.length) { toast('Nothing to download'); return; }
  const range = rp.from || rp.to ? (rp.from || '…') + ' to ' + (rp.to || '…') : 'All dates';
  const sheet = [
    [{ s: 'Butil by Salt & Pepperr — Sales Report', bold: true }],
    ['Range: ' + range + (rp.sel.size ? ' (selected rows only)' : '') + '   Generated: ' + fmtDT(new Date().toISOString())],
    [],
    ['Date', 'SKU', 'Product Sold', 'Quantity Sold', 'Price per Product', 'Discount', 'Total Profit', 'Sold By'].map(h => ({ s: h }))
  ];
  rows.forEach(r => sheet.push([fmtDT(r.date), r.sku, r.name, r.qty, { n: +r.price.toFixed(2) }, { n: +r.disc.toFixed(2) }, { n: +r.profit.toFixed(2) }, r.staff]));
  sheet.push([]);
  sheet.push([{ s: 'TOTAL' }, '', '', rows.reduce((a, r) => a + r.qty, 0), '', { n: +rows.reduce((a, r) => a + r.disc, 0).toFixed(2) }, { n: +rows.reduce((a, r) => a + r.profit, 0).toFixed(2), bold: true }, '']);
  try {
    const bytes = XLSX_LITE.build('Sales Report', sheet, [22, 14, 28, 14, 18, 14, 16, 20]);
    await XLSX_LITE.save(bytes, 'Butil_Sales_Report_' + todayKey() + '.xlsx');
    toast('Report ready');
  } catch (e) { console.error(e); toast('Could not save the file'); }
}

/* ======================= STOCKS (ingredients) ======================= */
let stkQ = '', stkSel = new Set();
const round3 = n => Math.round((+n || 0) * 1000) / 1000;
/* Optional auto-deduct: only ingredients switched on (g.auto) with the sold product listed in g.uses are reduced.
   Never goes below 0. Returns what was actually taken so a refund can put it back. */
function applyDeductions(lines) {
  const out = [];
  D().ingredients.forEach(g => {
    if (!g.auto || !Array.isArray(g.uses)) return;
    let need = 0; lines.forEach(l => { const u = g.uses.find(x => x.pid === l.pid); if (u) need += (+u.amt || 0) * l.qty; });
    need = round3(need); if (need <= 0) return;
    const have = +g.qty || 0, amt = Math.min(need, have);
    g.qty = round3(have - amt);
    out.push({ iid: g.id, name: g.name, unit: g.unit || '', amt, short: round3(need - amt) });
  });
  return out;
}
const stkStatus = i => ((+i.qty || 0) > 0 ? 'In stock' : 'Out of Stock');
function parseDay(s) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
const fmtDay = s => { const d = parseDay(s); return d ? d.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: '2-digit' }) : '—'; };
function daysLeft(s) { const d = parseDay(s); if (!d) return null; const t = new Date(); t.setHours(0, 0, 0, 0); return Math.round((d - t) / 864e5); }
function expTag(s) {
  const n = daysLeft(s); if (n === null) return '';
  if (n < 0) return '<span class="exp-tag bad">Expired</span>';
  if (n <= 7) return '<span class="exp-tag soon">' + (n === 0 ? 'Expires today' : 'Expires in ' + n + 'd') + '</span>';
  return '';
}
const fmtQty = i => (+i.qty || 0).toLocaleString('en-PH', { maximumFractionDigits: 3 }) + (i.unit ? ' ' + i.unit : '');

function pgStocks(c) {
  c.innerHTML = '<div class="page-head"><h2>Stocks Management</h2><div class="toolbar" style="margin:0"><button class="btn btn-ghost" id="stk-print" title="Print" aria-label="Print">🖨</button><button class="btn btn-ghost" id="stk-pdf" title="Download PDF" aria-label="Download PDF">' + ICONS.dl + '</button><button class="btn btn-danger" id="stk-del" hidden>Delete selected</button><button class="btn btn-ghost" id="stk-import" title="Import Excel" aria-label="Import Excel">' + ICONS.up + '</button><button class="btn btn-primary" id="stk-add">+ Add stock</button></div></div>' +
    '<div class="toolbar"><input id="stk-q" class="grow" type="search" placeholder="Search SKU, ingredient, quantity, date or status…" value="' + esc(stkQ) + '" autocomplete="off"></div>' +
    '<div class="cards stk-cards" id="stk-sum"></div><div class="table-wrap" id="stk-table"></div>';
  $('#stk-q', c).oninput = e => { stkQ = e.target.value; renderStocks(); };
  $('#stk-add', c).onclick = () => stockForm();
  $('#stk-import', c).onclick = () => importProductsModal();
  $('#stk-print', c).onclick = () => exportStocks('print');
  $('#stk-pdf', c).onclick = () => exportStocks('pdf');
  $('#stk-del', c).onclick = async () => {
    const n = stkSel.size; if (!n) return;
    if (!await confirmBox('Delete ' + n + ' ingredient' + (n > 1 ? 's' : '') + '?', 'This cannot be undone.', 'Delete', true)) return;
    D().ingredients = D().ingredients.filter(i => !stkSel.has(i.id)); stkSel.clear(); Store.save(); toast('Deleted'); renderStocks();
  };
  renderStocks();
}
function stkFiltered() {
  const q = stkQ.trim().toLowerCase();
  return D().ingredients.slice().sort((a, b) => a.no - b.no).filter(i => !q ||
    [i.no, i.sku, i.name, fmtQty(i), i.exp, fmtDay(i.exp), stkStatus(i), i.auto ? 'auto-deduct' : '', (daysLeft(i.exp) !== null && daysLeft(i.exp) < 0) ? 'expired' : ''].join(' ').toLowerCase().includes(q));
}
function renderStocks() {
  const t = $('#stk-table'); if (!t) return;
  const all = D().ingredients, list = stkFiltered();
  const ids = new Set(all.map(i => i.id)); stkSel.forEach(i => { if (!ids.has(i)) stkSel.delete(i); });
  const inS = all.filter(i => (+i.qty || 0) > 0).length, warn = all.filter(i => { const n = daysLeft(i.exp); return n !== null && n <= 7; }).length;
  $('#stk-sum').innerHTML =
    '<div class="card stat"><div class="k">Ingredients</div><div class="v">' + all.length + '</div></div>' +
    '<div class="card stat"><div class="k">In stock</div><div class="v">' + inS + '</div></div>' +
    '<div class="card stat"><div class="k">Out of Stock</div><div class="v">' + (all.length - inS) + '</div></div>' +
    '<div class="card stat"><div class="k">Expired / expiring ≤ 7 days</div><div class="v">' + warn + '</div></div>';
  const allOn = list.length && list.every(i => stkSel.has(i.id));
  t.innerHTML = '<table style="min-width:700px"><thead><tr><th><input type="checkbox" id="stk-all" ' + (allOn ? 'checked' : '') + ' aria-label="Select all"></th><th>Auto Number</th><th>SKU</th><th>Ingredient Name</th><th class="num">Quantity</th><th>Expiration Date</th><th>Status</th><th>Action</th></tr></thead><tbody>' +
    (list.length ? list.map(i => {
      const inStock = (+i.qty || 0) > 0;
      return '<tr><td><input type="checkbox" data-sel="' + i.id + '" ' + (stkSel.has(i.id) ? 'checked' : '') + '></td><td>' + i.no + '</td><td class="nowrap">' + esc(i.sku) + '</td><td><b>' + esc(i.name) + '</b>' + (i.auto ? '<div><span class="auto-tag" title="Reduces automatically when its products are sold">Auto-deduct · ' + (i.uses || []).length + ' product' + ((i.uses || []).length === 1 ? '' : 's') + '</span></div>' : '') + '</td>' +
        '<td class="num">' + esc(fmtQty(i)) + '</td><td class="nowrap">' + fmtDay(i.exp) + ' ' + expTag(i.exp) + '</td>' +
        '<td><span class="badge ' + (inStock ? 'stk-in' : 'stk-out') + '">' + stkStatus(i) + '</span></td>' +
        '<td class="nowrap"><button class="btn btn-ghost btn-sm" data-edit="' + i.id + '">Edit</button></td></tr>';
    }).join('') : '<tr><td colspan="8" class="empty">' + (all.length ? 'No ingredients match your search.' : 'No ingredients yet. Tap “+ Add stock” to start.') + '</td></tr>') + '</tbody></table>';
  $('#stk-all', t).onchange = e => { list.forEach(i => e.target.checked ? stkSel.add(i.id) : stkSel.delete(i.id)); renderStocks(); };
  $$('[data-sel]', t).forEach(cb => cb.onchange = () => { cb.checked ? stkSel.add(cb.dataset.sel) : stkSel.delete(cb.dataset.sel); updStkDel(); });
  $$('[data-edit]', t).forEach(b => b.onclick = () => stockForm(b.dataset.edit));
  updStkDel();
}
function updStkDel() {
  const b = $('#stk-del'); if (!b) return;
  b.hidden = stkSel.size === 0; b.textContent = stkSel.size ? 'Delete selected (' + stkSel.size + ')' : 'Delete selected';
}
function stockForm(id) {
  const it = id ? D().ingredients.find(x => x.id === id) : null;
  let n = D().counters.ingredient + 1;
  const used = new Set(D().ingredients.map(x => x.sku.toLowerCase()));
  while (used.has(('ING-' + pad(n, 4)).toLowerCase())) n++;
  const sku = it ? it.sku : 'ING-' + pad(n, 4);
  const uses = it && Array.isArray(it.uses) ? it.uses.filter(u => D().products.some(p => p.id === u.pid)).map(u => ({ pid: u.pid, amt: u.amt })) : [];
  const autoBlock = '<div class="full"><label class="check" for="s-auto"><input type="checkbox" id="s-auto"' + (it && it.auto ? ' checked' : '') + '> Deduct automatically when products are sold</label>' +
    '<div class="small muted">Optional. When on, this ingredient is reduced each time one of the products below is sold.</div>' +
    '<div id="s-uses-box" hidden><label>Amount used per 1 product sold</label><div id="s-uses"></div><button type="button" class="btn btn-ghost btn-sm" id="s-use-add">+ Add product</button></div></div>';
  const o = openModal('<h3>' + (it ? 'Edit stock' : 'Add stock') + '</h3><div class="form-grid">' +
    '<div><label for="s-sku">SKU *</label><input id="s-sku" type="text" maxlength="24" value="' + esc(sku) + '"></div>' +
    '<div><label for="s-name">Ingredient name *</label><input id="s-name" type="text" maxlength="60" value="' + esc(it ? it.name : '') + '"></div>' +
    '<div><label for="s-qty">Quantity <span class="muted small">optional</span></label><input id="s-qty" type="number" inputmode="decimal" min="0" step="any" placeholder="0" value="' + (it ? it.qty : '') + '"></div>' +
    '<div><label for="s-unit">Unit <span class="muted small">optional</span></label><input id="s-unit" type="text" maxlength="12" placeholder="kg, L, pcs" value="' + esc(it ? it.unit || '' : '') + '"></div>' +
    '<div class="full"><label for="s-exp">Expiration date <span class="muted small">optional</span></label><input id="s-exp" type="date" value="' + esc(it ? it.exp || '' : '') + '"></div>' + autoBlock + '</div>' +
    '<div id="s-err" class="error" hidden></div><div class="actions"><button class="btn btn-ghost" id="s-cancel">Cancel</button><button class="btn btn-primary" id="s-save">Save</button></div>');
  if (!it) setTimeout(() => $('#s-name', o).focus(), 50);
  const ubox = $('#s-uses-box', o), ulist = $('#s-uses', o);
  const drawUses = () => {
    ubox.hidden = !$('#s-auto', o).checked;
    const prods = D().products.slice().sort((x, y) => x.name.localeCompare(y.name)), unit = $('#s-unit', o).value.trim() || 'units';
    ulist.innerHTML = uses.length ? uses.map((u, i) => '<div class="use-row"><select data-up="' + i + '" aria-label="Product"><option value="">Select product…</option>' +
      prods.map(p => '<option value="' + p.id + '"' + (p.id === u.pid ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + '</select>' +
      '<input type="number" inputmode="decimal" min="0" step="any" placeholder="Amount" aria-label="Amount used" data-ua="' + i + '" value="' + u.amt + '"><span class="small muted nowrap">' + esc(unit) + '</span>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-ur="' + i + '" aria-label="Remove">✕</button></div>').join('') : '<div class="small muted" style="margin-bottom:6px">No products added yet.</div>';
    $$('[data-up]', ulist).forEach(el => el.onchange = () => { uses[+el.dataset.up].pid = el.value; });
    $$('[data-ua]', ulist).forEach(el => el.oninput = () => { uses[+el.dataset.ua].amt = el.value; });
    $$('[data-ur]', ulist).forEach(el => el.onclick = () => { uses.splice(+el.dataset.ur, 1); drawUses(); });
  };
  $('#s-auto', o).onchange = () => { if ($('#s-auto', o).checked && !uses.length) uses.push({ pid: '', amt: '' }); drawUses(); };
  $('#s-use-add', o).onclick = () => { uses.push({ pid: '', amt: '' }); drawUses(); };
  $('#s-unit', o).oninput = drawUses;
  drawUses();
  $('#s-cancel', o).onclick = () => closeModal(o);
  $('#s-save', o).onclick = () => {
    const skuV = $('#s-sku', o).value.trim(), name = $('#s-name', o).value.trim(), qty = $('#s-qty', o).value.trim() === '' ? 0 : parseFloat($('#s-qty', o).value),
          unit = $('#s-unit', o).value.trim(), exp = $('#s-exp', o).value;
    const err = m => { const e = $('#s-err', o); e.textContent = m; e.hidden = false; };
    if (!skuV) return err('SKU is required.');
    if (D().ingredients.some(x => x.sku.toLowerCase() === skuV.toLowerCase() && (!it || x.id !== it.id))) return err('That SKU already exists.');
    if (!name) return err('Ingredient name is required.');
    if (isNaN(qty) || qty < 0) return err('Enter a valid quantity (0 or more).');
    if (exp && !parseDay(exp)) return err('Enter a valid expiration date.');
    const autoOn = $('#s-auto', o).checked; let useList = [];
    if (autoOn) {
      const seen = new Set();
      for (const u of uses) {
        const amt = parseFloat(u.amt);
        if (!u.pid) return err('Choose a product for every row (or remove the empty row).');
        if (isNaN(amt) || amt <= 0) return err('Enter an amount greater than 0 for each product.');
        if (seen.has(u.pid)) return err('Each product can only be listed once.');
        seen.add(u.pid); useList.push({ pid: u.pid, amt });
      }
      if (!useList.length) return err('Add at least one product that uses this ingredient.');
    }
    const keepUses = autoOn ? useList : ((it && it.uses) || []);   // switching off keeps the setup for later
    if (it) Object.assign(it, { sku: skuV, name, qty, unit, exp, auto: autoOn, uses: keepUses });
    else {
      const no = D().counters.ingredient + 1; D().counters.ingredient = no;
      D().ingredients.push({ id: 'i' + Store.uid(), no, sku: skuV, name, qty, unit, exp, auto: autoOn, uses: keepUses });
    }
    Store.save(); closeModal(o); toast(it ? 'Stock updated' : 'Stock added'); renderStocks();
  };
}

/* ======================= INIT ======================= */
window.addEventListener('screenfit', () => {
  if (!S) return;
  if (ScreenFit.nav !== 'drawer') toggleNav(false);                 // drawer only exists on small / portrait screens
  if (page === 'dashboard') pgDashboard($('#content'));             // redraw the chart for the new width
});

document.addEventListener('DOMContentLoaded', () => {
  Store.load();
  $('#login-form').addEventListener('submit', doLogin);
  $('#show-pass').onchange = e => { $('#login-pass').type = e.target.checked ? 'text' : 'password'; };
  $('#logout-btn').onclick = async () => { if (await confirmBox('Log out?', 'You will need to sign in again.', 'Logout')) doLogout(); };
  $('#menu-btn').onclick = () => toggleNav(true);
  $('#scrim').onclick = () => toggleNav(false);

  // Android hardware back button
  try {
    const A = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
    if (A && A.addListener) A.addListener('backButton', () => {
      const ov = $$('.overlay'); if (ov.length) { closeModal(ov[ov.length - 1]); return; }
      if ($('#sidenav').classList.contains('open')) { toggleNav(false); return; }
      const cartEl = $('#cart'); if (cartEl && cartEl.classList.contains('open')) { cartEl.classList.remove('open'); return; }
      if (S && rcOpen && page === 'receipts') { rcOpen = null; renderReceipts(); return; }
      if (S) { toast('Use Logout to sign out'); return; }
      A.exitApp();
    });
  } catch (e) {}
});
