'use strict';
/* ===== Butil POS - Cloud Sync =====
   Keeps the offline app exactly as it is (data stays in this device's storage) and mirrors it to the
   owner's own Firebase project: Firebase Authentication (email + password) + Cloud Firestore, over plain REST.
   Every category / product / ingredient / sale is one record; each record carries the time it was changed (u, newest
   change wins) and the time it was uploaded (s, used by other devices to find what is new). Deletions are kept as tombstones so they reach the other devices too. */
window.Cloud = (() => {
  const KEY = 'butil_cloud_v1';
  const KINDS = [['cat', 'categories'], ['prod', 'products'], ['ing', 'ingredients'], ['sale', 'sales']];
  const OVERLAP = 5 * 60 * 1000 * 1000;           // re-read the last 5 minutes on every pull (clock differences between devices)
  const DEF = { apiKey: '', projectId: '', email: '', uid: '', refresh: '', idToken: '', idExp: 0, auto: true, ready: false,
                lastPull: 0, synced: {}, mod: {}, metaHash: '', lastSync: 0, lastErr: '', base: '' };
  const load = () => { try { return Object.assign({}, DEF, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { return Object.assign({}, DEF); } };
  let st = load(), timer = null, running = false, again = false, applying = false, lastU = 0, listeners = [];
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
  const notify = () => listeners.forEach(f => { try { f(); } catch (e) {} });

  /* ---------- helpers ---------- */
  const hash = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36) + '.' + s.length; };
  const nextU = () => { lastU = Math.max(lastU + 1, Date.now() * 1000); return lastU; };
  const AUTH = () => st.base || 'https://identitytoolkit.googleapis.com', TOKEN = () => st.base || 'https://securetoken.googleapis.com', STORE = () => st.base || 'https://firestore.googleapis.com';
  const D = () => Store.data;
  function friendly(e) {
    const m = String((e && e.message) || e || '');
    if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return 'No internet connection. It will retry automatically.';
    if (/EMAIL_NOT_FOUND|INVALID_PASSWORD|INVALID_LOGIN_CREDENTIALS/.test(m)) return 'Wrong email or password.';
    if (/EMAIL_EXISTS/.test(m)) return 'That email already has an account. Tap Sign in instead.';
    if (/WEAK_PASSWORD/.test(m)) return 'Password must be at least 6 characters.';
    if (/OPERATION_NOT_ALLOWED/.test(m)) return 'Email/Password sign-in is not enabled in your Firebase project (Authentication > Sign-in method).';
    if (/API key not valid|API_KEY_INVALID|INVALID_API_KEY/i.test(m)) return 'The API key is not valid. Copy it again from Firebase Project settings.';
    if (/TOO_MANY_ATTEMPTS/.test(m)) return 'Too many attempts. Wait a few minutes and try again.';
    if (/PERMISSION_DENIED|insufficient permissions/i.test(m)) return 'Firestore refused access. Check that you published the security rules from the setup guide.';
    if (/NOT_FOUND|database.*not exist|does not exist/i.test(m)) return 'Firestore database not found. Create it in your Firebase project (Firestore Database > Create database).';
    if (/TOKEN_EXPIRED|INVALID_REFRESH_TOKEN|USER_DISABLED|USER_NOT_FOUND/.test(m)) return 'Your sign-in expired. Please sign in again.';
    return m || 'Something went wrong.';
  }
  async function http(url, opts) {
    const r = await fetch(url, opts); let j = null; try { j = await r.json(); } catch (e) {}
    if (!r.ok) { const er = new Error((j && j.error && (j.error.message || j.error.status)) || ('HTTP ' + r.status)); er.status = r.status; throw er; }
    return j;
  }

  /* ---------- Firebase Authentication ---------- */
  async function signIn(create, password) {
    const j = await http(AUTH() + '/v1/accounts:' + (create ? 'signUp' : 'signInWithPassword') + '?key=' + encodeURIComponent(st.apiKey),
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: st.email, password, returnSecureToken: true }) });
    st.uid = j.localId; st.refresh = j.refreshToken; st.idToken = j.idToken; st.idExp = Date.now() + (Math.max(60, +j.expiresIn || 3600) - 60) * 1000; persist();
  }
  async function token() {
    if (st.idToken && Date.now() < st.idExp) return st.idToken;
    if (!st.refresh) throw new Error('TOKEN_EXPIRED');
    const j = await http(TOKEN() + '/v1/token?key=' + encodeURIComponent(st.apiKey),
      { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(st.refresh) });
    st.idToken = j.id_token; st.refresh = j.refresh_token || st.refresh; st.uid = j.user_id || st.uid; st.idExp = Date.now() + (Math.max(60, +j.expires_in || 3600) - 60) * 1000; persist();
    return st.idToken;
  }

  /* ---------- Cloud Firestore (REST) ---------- */
  const docsRoot = () => 'projects/' + encodeURIComponent(st.projectId) + '/databases/(default)/documents';
  async function fs(path, body) {
    const t = await token();
    return http(STORE() + '/v1/' + docsRoot() + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(body) });
  }
  const dec = d => { const f = d.fields || {}; return { kind: (f.kind || {}).stringValue || '', rid: (f.rid || {}).stringValue || '', u: +((f.u || {}).integerValue || 0), s: +((f.s || {}).integerValue || 0), del: !!(f.del || {}).booleanValue, data: (f.data || {}).stringValue || '' }; };
  async function query(minU) {
    const out = new Map(); let from = minU;
    for (;;) {
      const res = await fs('/users/' + st.uid + ':runQuery', { structuredQuery: { from: [{ collectionId: 'records' }],
        where: { fieldFilter: { field: { fieldPath: 's' }, op: 'GREATER_THAN_OR_EQUAL', value: { integerValue: String(from) } } },
        orderBy: [{ field: { fieldPath: 's' }, direction: 'ASCENDING' }], limit: 300 } });
      const docs = (res || []).filter(x => x.document).map(x => dec(x.document));
      docs.forEach(r => { const k = r.kind + '_' + r.rid, o = out.get(k); if (!o || r.s >= o.s) out.set(k, r); });
      if (docs.length < 300) break;
      const mx = docs[docs.length - 1].s; from = mx > from ? mx : from + 1;
    }
    return Array.from(out.values());
  }
  async function commit(items) {      // items: [{kind, rid, u, del, data}]
    for (let i = 0; i < items.length; i += 400) {
      const writes = items.slice(i, i + 400).map(r => ({ update: { name: docsRoot() + '/users/' + st.uid + '/records/' + r.kind + '_' + r.rid,
        fields: { kind: { stringValue: r.kind }, rid: { stringValue: r.rid }, u: { integerValue: String(r.u) }, s: { integerValue: String(r.s) }, del: { booleanValue: !!r.del }, data: { stringValue: r.data || '' } } } }));
      await fs(':commit', { writes });
      items.slice(i, i + 400).forEach(r => { if (r.after) r.after(); });
      persist();
    }
  }

  /* ---------- local records ---------- */
  function localMap() {
    const m = {}, d = D();
    KINDS.forEach(([k, arr]) => (d[arr] || []).forEach(o => { if (o && o.id != null) { const j = JSON.stringify(o); m[k + '_' + o.id] = { k, arr, id: String(o.id), json: j, h: hash(j) }; } }));
    return m;
  }
  function metaJson() {
    const d = D(), c = d.counters || {}, f = d.flags || {}, fl = {}; Object.keys(f).sort().forEach(k => { if (f[k]) fl[k] = true; });
    return JSON.stringify({ counters: { product: +c.product || 0, ingredient: +c.ingredient || 0, receipt: +c.receipt || 0 }, flags: fl });
  }
  function mergeMeta(r) {              // counters: highest wins; flags: any device's "done" counts
    const d = D(); d.counters = d.counters || {}; d.flags = d.flags || {}; let ch = false;
    Object.keys(r.counters || {}).forEach(k => { if ((+r.counters[k] || 0) > (+d.counters[k] || 0)) { d.counters[k] = +r.counters[k]; ch = true; } });
    Object.keys(r.flags || {}).forEach(k => { if (r.flags[k] && !d.flags[k]) { d.flags[k] = true; ch = true; } });
    return ch;
  }
  function scan() {                    // remember WHEN each locally changed record changed (for newest-wins)
    const L = localMap(), now = nextU();
    Object.keys(L).forEach(k => { if (L[k].h === st.synced[k]) delete st.mod[k]; else if (!st.mod[k] || st.mod[k].h !== L[k].h) st.mod[k] = { h: L[k].h, u: now }; });
    Object.keys(st.synced).forEach(k => { if (!L[k] && (!st.mod[k] || st.mod[k].h !== 'del')) st.mod[k] = { h: 'del', u: now }; });
    return L;
  }
  const saveLocal = () => { applying = true; try { Store.save(); } finally { applying = false; } };
  function refreshUI() {
    try {
      if (typeof document === 'undefined' || typeof page === 'undefined' || !page || typeof go !== 'function' || !S) return;
      if (document.querySelector('.overlay') || page === 'cloud') return;
      if (page === 'pos' && typeof cart !== 'undefined' && cart.length) return;
      go(page);
    } catch (e) {}
  }

  /* ---------- sync ---------- */
  async function pull() {
    const docs = await query(Math.max(0, st.lastPull - OVERLAP));
    let changed = false, maxU = st.lastPull, remoteMeta = null; const L = localMap(), d = D();
    for (const r of docs) {
      maxU = Math.max(maxU, r.s);
      if (r.kind === 'meta') { try { remoteMeta = JSON.parse(r.data); } catch (e) {} continue; }
      const kd = KINDS.find(x => x[0] === r.kind); if (!kd) continue;
      const key = r.kind + '_' + r.rid, loc = L[key], sh = st.synced[key];
      const localChanged = loc ? loc.h !== sh : sh !== undefined;
      if (localChanged && st.mod[key] && st.mod[key].u > r.u) continue;           // this device changed it later: keep ours
      if (r.del) { if (loc) { d[kd[1]] = d[kd[1]].filter(o => String(o.id) !== r.rid); changed = true; } delete st.synced[key]; delete st.mod[key]; continue; }
      let obj; try { obj = JSON.parse(r.data); } catch (e) { continue; }
      const h = hash(JSON.stringify(obj));
      if (loc && loc.h === h) { st.synced[key] = h; delete st.mod[key]; continue; }
      const i = d[kd[1]].findIndex(o => String(o.id) === r.rid);
      if (i >= 0) d[kd[1]][i] = obj; else d[kd[1]].push(obj);
      st.synced[key] = h; delete st.mod[key]; changed = true;
    }
    if (remoteMeta && mergeMeta(remoteMeta)) changed = true;
    if (remoteMeta && JSON.stringify({ counters: remoteMeta.counters, flags: remoteMeta.flags }) === metaJson()) st.metaHash = hash(metaJson());
    st.lastPull = maxU;
    if (changed) { d.ingredients.sort((a, b) => (a.no || 0) - (b.no || 0)); saveLocal(); }
    return changed;
  }
  async function push() {
    const L = scan(), items = [];
    Object.keys(L).forEach(k => { if (L[k].h !== st.synced[k]) { const o = L[k]; items.push({ kind: o.k, rid: o.id, u: (st.mod[k] && st.mod[k].u) || nextU(), s: nextU(), data: o.json, after: () => { st.synced[k] = o.h; delete st.mod[k]; } }); } });
    Object.keys(st.synced).forEach(k => { if (!L[k]) { const i = k.indexOf('_'); items.push({ kind: k.slice(0, i), rid: k.slice(i + 1), u: (st.mod[k] && st.mod[k].u) || nextU(), s: nextU(), del: true, data: '', after: () => { delete st.synced[k]; delete st.mod[k]; } }); } });
    const mj = metaJson(), mh = hash(mj);
    if (mh !== st.metaHash) items.push({ kind: 'meta', rid: 'meta', u: nextU(), s: nextU(), data: mj, after: () => { st.metaHash = mh; } });
    if (items.length) await commit(items);
    return items.length;
  }
  async function sync() {
    if (!st.ready || !st.uid) return;
    if (running) { again = true; return; }
    running = true; notify();
    try {
      scan(); const changed = await pull(); await push();
      st.lastSync = Date.now(); st.lastErr = ''; persist();
      if (changed) refreshUI();
    } catch (e) { st.lastErr = friendly(e); persist(); }
    finally { running = false; notify(); if (again) { again = false; schedule(1500); } }
  }
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(() => { if (st.ready && st.auto) { try { scan(); persist(); } catch (e) {} sync(); } }, ms); }
  function touch() { if (applying || !st.ready) return; try { scan(); persist(); } catch (e) {} if (st.auto) schedule(2500); }
  const pending = () => { if (!st.ready) return 0; try { const L = localMap(); let n = 0; Object.keys(L).forEach(k => { if (L[k].h !== st.synced[k]) n++; }); Object.keys(st.synced).forEach(k => { if (!L[k]) n++; }); return n; } catch (e) { return 0; } };

  /* ---------- connect / disconnect ---------- */
  async function connect(cfg, password, create) {
    st.apiKey = cfg.apiKey.trim(); st.projectId = cfg.projectId.trim(); st.email = cfg.email.trim().toLowerCase(); if (cfg.base) st.base = cfg.base;
    await signIn(create, password);
    const remote = await query(0), live = remote.filter(r => r.kind !== 'meta' && !r.del);
    return { remote, liveCount: live.length };
  }
  async function adopt(mode, remote) {       // 'download': this device takes the cloud data   |   'upload': the cloud takes this device's data
    const d = D(); st.synced = {}; st.mod = {}; st.metaHash = ''; st.lastPull = 0;
    const live = remote.filter(r => r.kind !== 'meta' && !r.del), meta = remote.find(r => r.kind === 'meta');
    if (mode === 'download') {
      KINDS.forEach(([, arr]) => { d[arr] = []; });
      live.forEach(r => { const kd = KINDS.find(x => x[0] === r.kind); if (!kd) return; try { const o = JSON.parse(r.data); d[kd[1]].push(o); st.synced[r.kind + '_' + r.rid] = hash(JSON.stringify(o)); } catch (e) {} });
      d.ingredients.sort((a, b) => (a.no || 0) - (b.no || 0));
      if (meta) { try { const m = JSON.parse(meta.data); d.flags = Object.assign({}, m.flags || {}); mergeMeta(m); } catch (e) {} }
      st.lastPull = remote.reduce((a, r) => Math.max(a, r.s), 0);
      saveLocal(); Store.load();               // re-runs the built-in menu setup on top of the cloud data
    } else {
      const L = localMap();                    // cloud records this device does not have are removed from the cloud
      live.forEach(r => { const k = r.kind + '_' + r.rid; if (!L[k]) st.synced[k] = 'x'; });
    }
    st.ready = true; st.lastErr = ''; persist(); notify();
    await sync();
  }
  function signOut() { st.ready = false; st.uid = ''; st.refresh = ''; st.idToken = ''; st.synced = {}; st.mod = {}; st.metaHash = ''; st.lastPull = 0; st.lastErr = ''; clearTimeout(timer); persist(); notify(); }
  function setAuto(v) { st.auto = !!v; persist(); notify(); if (v) schedule(500); }

  function start() {
    if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('online', () => { if (st.ready) schedule(800); });
    if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', () => { if (!document.hidden && st.ready && st.auto) schedule(800); });
    setInterval(() => { if (st.ready && st.auto && !running) sync(); }, 60000);
    if (st.ready && st.auto) schedule(2000);
  }

  return { get st() { return st; }, onChange(f) { listeners.push(f); return () => { listeners = listeners.filter(x => x !== f); }; },
           connect, adopt, sync, touch, signOut, setAuto, pending, start, friendly, get running() { return running; } };
})();

/* ======================= Cloud Sync page ======================= */
const FIRESTORE_RULES = "rules_version = '2';\nservice cloud.firestore {\n  match /databases/{database}/documents {\n    match /users/{uid}/{document=**} {\n      allow read, write: if request.auth != null && request.auth.uid == uid;\n    }\n  }\n}";
function pgCloud(c) {
  const C = Cloud, st = C.st;
  const tm = t => t ? new Date(t).toLocaleString('en-PH', { month: 'short', day: '2-digit', hour: 'numeric', minute: '2-digit' }) : 'never';
  const guide = '<div class="card"><h3>Setup guide (one time, about 10 minutes)</h3><ol class="pr-steps">' +
    '<li>Go to <b>console.firebase.google.com</b>, sign in with a Google account and tap <b>Create a project</b>. Turn Google Analytics off.</li>' +
    '<li><b>Build &gt; Authentication &gt; Get started &gt; Email/Password</b>: switch <b>Enable</b> on and save.</li>' +
    '<li><b>Build &gt; Firestore Database &gt; Create database</b>: pick a location near you (for example <b>asia-southeast1</b>) and <b>Production mode</b>. Then open the <b>Rules</b> tab, replace everything with the rules below and tap <b>Publish</b>.</li>' +
    '<li><b>Project settings (gear icon) &gt; General</b>: copy the <b>Project ID</b> and the <b>Web API Key</b> into the form above.</li>' +
    '<li>Tap <b>Create account</b> once (choose the shop email + a password). On every other device, use <b>Sign in</b> with the same email and password.</li></ol>' +
    '<pre class="rules" id="cl-rules">' + esc(FIRESTORE_RULES) + '</pre><button class="btn btn-ghost btn-sm" id="cl-copy">Copy rules</button></div>';
  const render = () => {
    if (page !== 'cloud' || !$('#cloud-root')) return;
    const root = $('#cloud-root');
    if (!st.ready) {
      root.innerHTML = '<div class="card"><h3>Connect to your cloud database</h3><div class="small muted">Your sales, products, categories and stocks are saved in your own free Firebase project and kept in sync on every device. The app still works without internet and catches up when it is back online.</div>' +
        '<div class="form-grid" style="margin-top:6px"><div><label for="cl-key">Web API key *</label><input id="cl-key" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(st.apiKey) + '"></div>' +
        '<div><label for="cl-pid">Project ID *</label><input id="cl-pid" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(st.projectId) + '"></div>' +
        '<div><label for="cl-em">Email *</label><input id="cl-em" type="text" inputmode="email" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(st.email) + '"></div>' +
        '<div><label for="cl-pw">Password *</label><input id="cl-pw" type="password" autocomplete="off"></div></div>' +
        '<div id="cl-err" class="error" hidden></div><div class="actions"><button class="btn btn-ghost" id="cl-new">Create account</button><button class="btn btn-primary" id="cl-in">Sign in</button></div></div>' + guide;
      $('#cl-copy', root).onclick = () => { try { navigator.clipboard.writeText(FIRESTORE_RULES); toast('Rules copied'); } catch (e) { toast('Select the rules text and copy it'); } };
      const go2 = async create => {
        const err = $('#cl-err', root), btns = [$('#cl-new', root), $('#cl-in', root)], show = m => { err.textContent = m; err.hidden = !m; };
        const cfg = { apiKey: $('#cl-key', root).value, projectId: $('#cl-pid', root).value, email: $('#cl-em', root).value }, pw = $('#cl-pw', root).value;
        if (!cfg.apiKey.trim() || !cfg.projectId.trim() || !cfg.email.trim() || !pw) { show('Fill in all four fields.'); return; }
        show(''); btns.forEach(b => b.disabled = true);
        try {
          const r = await C.connect(cfg, pw, create);
          if (!r.liveCount) { await C.adopt('upload', r.remote); toast('Connected. Your data is being uploaded.'); render(); return; }
          askChoice(r);
        } catch (e) { show(C.friendly(e)); } finally { btns.forEach(b => b.disabled = false); }
      };
      $('#cl-new', root).onclick = () => go2(true); $('#cl-in', root).onclick = () => go2(false);
      return;
    }
    const pend = C.pending();
    root.innerHTML = '<div class="card"><h3>☁️ Connected</h3><div class="small muted">' + esc(st.email) + '</div>' +
      '<div class="cards" style="margin-top:8px"><div class="card stat"><div class="k">Last synced</div><div class="v" style="font-size:18px">' + (C.running ? 'Syncing…' : tm(st.lastSync)) + '</div></div>' +
      '<div class="card stat"><div class="k">Waiting to upload</div><div class="v">' + pend + '</div></div></div>' +
      (st.lastErr ? '<div class="error">' + esc(st.lastErr) + '</div>' : '') +
      '<label class="check"><input type="checkbox" id="cl-auto"' + (st.auto ? ' checked' : '') + '> Sync automatically (after every sale and every minute)</label>' +
      '<div class="actions"><button class="btn btn-ghost" id="cl-out">Sign out</button><button class="btn btn-primary" id="cl-now"' + (C.running ? ' disabled' : '') + '>Sync now</button></div></div>' +
      '<div class="card"><h3>Good to know</h3><ul class="small muted" style="margin:0;padding-left:18px"><li>Sales, products, categories and stocks are synced. Printer settings and the login/time-in log stay on each device.</li><li>If two devices change the same item at the same time, the most recent change wins.</li><li>Sign out only disconnects this device. Nothing is deleted from the cloud or from this device.</li></ul></div>';
    $('#cl-now', root).onclick = () => C.sync();
    $('#cl-auto', root).onchange = e => C.setAuto(e.target.checked);
    $('#cl-out', root).onclick = async () => { if (await confirmBox('Sign out of cloud sync?', 'This device keeps its data but stops syncing until you sign in again.', 'Sign out', true)) { C.signOut(); render(); } };
  };
  const askChoice = r => {
    const o = openModal('<h3>Cloud already has data</h3><div class="small muted">Your cloud database already holds <b>' + r.liveCount + '</b> records. Choose which copy to keep:</div>' +
      '<div class="actions" style="flex-direction:column;align-items:stretch;gap:8px;margin-top:10px">' +
      '<button class="btn btn-primary" id="cl-dl">Use the cloud data on this device</button>' +
      '<button class="btn btn-ghost" id="cl-ul">Upload this device’s data instead (replaces the cloud)</button>' +
      '<button class="btn btn-ghost" id="cl-cx">Cancel</button></div><div class="small muted" style="margin-top:8px">New phone or tablet? Choose the first one.</div>');
    const run = async mode => { closeModal(o); try { await C.adopt(mode, r.remote); toast(mode === 'download' ? 'Cloud data loaded' : 'Cloud updated'); } catch (e) { toast(C.friendly(e)); } if (typeof go === 'function') go('cloud'); };
    $('#cl-dl', o).onclick = () => run('download');
    $('#cl-ul', o).onclick = async () => { if (await confirmBox('Replace the cloud data?', 'Everything in the cloud that is not on this device will be removed from the cloud.', 'Replace', true)) run('upload'); };
    $('#cl-cx', o).onclick = () => { closeModal(o); C.signOut(); render(); };
  };
  c.innerHTML = '<div class="page-head"><h2>Cloud Sync</h2></div><div id="cloud-root"></div>';
  render();
  if (pgCloud.off) pgCloud.off();
  pgCloud.off = C.onChange(render);
}

if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', () => Cloud.start());
