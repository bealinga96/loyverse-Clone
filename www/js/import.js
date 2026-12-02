'use strict';
/* ===== Import products from Excel (.xlsx) or CSV =====
   Expected columns (first row = headings): Product Name | Description | Price | Category (optional)
   A Category column is detected automatically: categories that do not exist yet are created
   and every product is assigned to the category written on its row.
   Fully offline: includes a tiny ZIP reader + inflate, so no library is needed.
   Only ADDS products to the existing product list; nothing already in the app is changed. */
const ProductImport = (function () {
  /* ---------- inflate (RFC 1951) ---------- */
  const LBASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
  const LEXT  = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
  const DBASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
  const DEXT  = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
  const CLORD = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];
  function huff(lengths, n) {
    const count = new Uint16Array(16), symbol = new Uint16Array(n), offs = new Uint16Array(16);
    for (let i = 0; i < n; i++) count[lengths[i]]++;
    for (let l = 1; l < 15; l++) offs[l + 1] = offs[l] + count[l];
    for (let i = 0; i < n; i++) if (lengths[i]) symbol[offs[lengths[i]]++] = i;
    return { count, symbol };
  }
  let fixedL = null, fixedD = null;
  function inflateRaw(src, outSize) {
    let pos = 0, bitbuf = 0, bitcnt = 0, op = 0, out = new Uint8Array(outSize > 0 ? outSize : src.length * 4);
    const bits = need => {
      let v = bitbuf;
      while (bitcnt < need) { if (pos >= src.length) throw new Error('Unexpected end of data'); v |= src[pos++] << bitcnt; bitcnt += 8; }
      bitbuf = v >>> need; bitcnt -= need;
      return v & ((1 << need) - 1);
    };
    const decode = h => {
      let code = 0, first = 0, index = 0;
      for (let len = 1; len <= 15; len++) {
        code |= bits(1);
        const c = h.count[len];
        if (code - c < first) return h.symbol[index + (code - first)];
        index += c; first += c; first <<= 1; code <<= 1;
      }
      throw new Error('Bad compressed data');
    };
    const put = b => {
      if (op >= out.length) { const n = new Uint8Array(out.length * 2 + 1024); n.set(out); out = n; }
      out[op++] = b;
    };
    let last;
    do {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        bitbuf = 0; bitcnt = 0;
        const len = src[pos] | (src[pos + 1] << 8); pos += 4;
        for (let i = 0; i < len; i++) put(src[pos++]);
      } else if (type === 1 || type === 2) {
        let lc, dc;
        if (type === 1) {
          if (!fixedL) {
            const l = new Uint8Array(288); let i = 0;
            for (; i < 144; i++) l[i] = 8; for (; i < 256; i++) l[i] = 9; for (; i < 280; i++) l[i] = 7; for (; i < 288; i++) l[i] = 8;
            fixedL = huff(l, 288); fixedD = huff(new Uint8Array(30).fill(5), 30);
          }
          lc = fixedL; dc = fixedD;
        } else {
          const nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
          const cl = new Uint8Array(19);
          for (let i = 0; i < ncode; i++) cl[CLORD[i]] = bits(3);
          const clc = huff(cl, 19);
          const lens = new Uint8Array(nlen + ndist); let i = 0;
          while (i < nlen + ndist) {
            const s = decode(clc);
            if (s < 16) lens[i++] = s;
            else {
              let prev = 0, rep;
              if (s === 16) { prev = lens[i - 1]; rep = 3 + bits(2); }
              else if (s === 17) rep = 3 + bits(3);
              else rep = 11 + bits(7);
              while (rep--) lens[i++] = prev;
            }
          }
          lc = huff(lens.subarray(0, nlen), nlen); dc = huff(lens.subarray(nlen), ndist);
        }
        for (;;) {
          let s = decode(lc);
          if (s < 256) put(s);
          else if (s === 256) break;
          else {
            s -= 257;
            const len = LBASE[s] + bits(LEXT[s]);
            const ds = decode(dc);
            const dist = DBASE[ds] + bits(DEXT[ds]);
            for (let k = 0; k < len; k++) put(out[op - dist]);
          }
        }
      } else throw new Error('Bad compressed data');
    } while (!last);
    return out.subarray(0, op);
  }

  /* ---------- ZIP reader ---------- */
  function unzip(buf) {
    const u = new Uint8Array(buf), dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
    let e = u.length - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('Not a valid .xlsx file');
    const total = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
    const dec = new TextDecoder('utf-8'), files = {};
    for (let i = 0; i < total; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
      const name = dec.decode(u.subarray(p + 46, p + 46 + nl));
      files[name] = { method, csize, usize, lo };
      p += 46 + nl + xl + cl;
    }
    return {
      read(name) {
        const f = files[name]; if (!f) return null;
        const lnl = dv.getUint16(f.lo + 26, true), lxl = dv.getUint16(f.lo + 28, true);
        const start = f.lo + 30 + lnl + lxl, data = u.subarray(start, start + f.csize);
        const bytes = f.method === 0 ? data : f.method === 8 ? inflateRaw(data, f.usize) : null;
        if (!bytes) throw new Error('Unsupported file compression');
        return dec.decode(bytes);
      },
      has: n => !!files[n]
    };
  }

  /* ---------- tiny XML helpers ---------- */
  const unesc = s => s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, g) => {
    if (g[0] === '#') return String.fromCodePoint(g[1] === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[g];
  });
  const attrs = s => { const o = {}; s.replace(/([\w:.-]+)\s*=\s*"([^"]*)"/g, (m, k, v) => { o[k] = unesc(v); return m; }); return o; };
  const textOf = xml => { let t = ''; xml.replace(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g, (m, g) => { t += g ? unesc(g) : ''; return m; }); return t; };
  const colIdx = ref => { const m = /^([A-Z]+)/i.exec(ref); let n = 0; if (m) for (const ch of m[1].toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

  function readXlsx(buf) {
    const z = unzip(buf);
    let sheetPath = 'xl/worksheets/sheet1.xml';
    const wb = z.read('xl/workbook.xml'), rels = z.read('xl/_rels/workbook.xml.rels');
    if (wb && rels) {
      const sm = /<sheet\b([^>]*?)\/?>/.exec(wb);
      if (sm) {
        const rid = attrs(sm[1])['r:id'];
        rels.replace(/<Relationship\b([^>]*?)\/?>/g, (m, a) => {
          const r = attrs(a);
          if (r.Id === rid && r.Target) sheetPath = r.Target.charAt(0) === '/' ? r.Target.slice(1) : 'xl/' + r.Target.replace(/^\.\//, '');
          return m;
        });
      }
    }
    if (!z.has(sheetPath)) throw new Error('Could not find the worksheet');
    const shared = [], ss = z.read('xl/sharedStrings.xml');
    if (ss) ss.replace(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g, (m, g) => { shared.push(g ? textOf(g.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')) : ''); return m; });
    const xml = z.read(sheetPath), rows = [];
    xml.replace(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g, (m, ra, body) => {
      const row = []; let auto = 0;
      (body || '').replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (mm, ca, inner) => {
        const a = attrs(ca), idx = a.r ? colIdx(a.r) : auto; auto = idx + 1;
        inner = inner || ''; let val = '';
        if (a.t === 'inlineStr') val = textOf(inner);
        else {
          const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner); const raw = v ? unesc(v[1]) : '';
          val = a.t === 's' ? (shared[+raw] || '') : raw;
        }
        row[idx] = val; return mm;
      });
      const ri = attrs(ra).r; rows[ri ? +ri - 1 : rows.length] = row; return m;
    });
    return Array.from(rows, r => r || []);
  }

  /* ---------- CSV ---------- */
  function readCsv(text) {
    text = text.replace(/^\uFEFF/, '');
    const first = text.split(/\r?\n/, 1)[0] || '';
    const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === sep) { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  /* ---------- rows -> products ---------- */
  const norm = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z]/g, '');
  function parsePrice(v) {
    if (typeof v === 'number') return v;
    const s = String(v == null ? '' : v).replace(/[₱,\s]/g, '').replace(/^php/i, '').replace(/^p(?=\d)/i, '');
    if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
    return parseFloat(s);
  }
  function extract(rows) {
    let h = -1, cName = -1, cDesc = -1, cPrice = -1, cCat = -1;
    for (let r = 0; r < Math.min(rows.length, 15) && h < 0; r++) {
      const cells = (rows[r] || []).map(norm); let n = -1, d = -1, p = -1, k = -1;
      cells.forEach((c, i) => {
        if (k < 0 && (c === 'category' || c === 'categories' || c === 'productcategory' || c === 'itemcategory' || c === 'group' || c === 'type')) k = i;
        else if (n < 0 && (c === 'productname' || c === 'name' || c === 'product' || c === 'item' || c === 'itemname')) n = i;
        else if (d < 0 && (c === 'description' || c === 'desc')) d = i;
        else if (p < 0 && (c === 'price' || c === 'unitprice' || c === 'sellingprice')) p = i;
      });
      if (n >= 0 && p >= 0) { h = r; cName = n; cDesc = d; cPrice = p; cCat = k; }
    }
    if (h < 0) throw new Error('Could not find the columns “Product Name”, “Description” and “Price” in the first rows of the file.');
    const items = [], bad = [];
    for (let r = h + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const name = String(row[cName] == null ? '' : row[cName]).trim();
      const desc = cDesc >= 0 ? String(row[cDesc] == null ? '' : row[cDesc]).trim() : '';
      const category = cCat >= 0 ? String(row[cCat] == null ? '' : row[cCat]).replace(/\s+/g, ' ').trim() : '';
      const rawP = row[cPrice]; const empty = !name && !desc && (rawP == null || String(rawP).trim() === '');
      if (empty) continue;
      const price = parsePrice(rawP);
      if (!name) { bad.push({ line: r + 1, why: 'missing product name' }); continue; }
      if (isNaN(price) || price < 0) { bad.push({ line: r + 1, name, why: 'invalid price' }); continue; }
      items.push({ name, description: desc, category, price: Math.round(price * 100) / 100, line: r + 1 });
    }
    return { items, bad, hasCategory: cCat >= 0 };
  }

  async function parseFile(file) {
    const buf = await file.arrayBuffer(), nm = (file.name || '').toLowerCase();
    let rows;
    if (nm.endsWith('.csv') || nm.endsWith('.txt')) rows = readCsv(new TextDecoder('utf-8').decode(buf));
    else if (nm.endsWith('.xls') && !nm.endsWith('.xlsx')) throw new Error('Old .xls files are not supported. Please save the file as .xlsx and try again.');
    else rows = readXlsx(buf);
    return extract(rows);
  }
  return { parseFile, readXlsx, readCsv, extract, inflateRaw };
})();

/* ---------- UI: shared by the Inventory and Stocks pages ---------- */
const catKey = n => String(n || '').replace(/\s+/g, ' ').trim().toLowerCase();
function importProductsModal(onDone) {
  let ready = [], skippedDup = [], bad = [], hasCat = false;
  const DEF = '__imported';
  const o = openModal('<h3>Import products from Excel</h3>' +
    '<div class="small muted">Upload an .xlsx (or .csv) file with these columns in the first row: <b>Product Name</b>, <b>Description</b>, <b>Price</b> and <b>Category</b>. The Category column is detected automatically: each product is placed in the category written on its row, and any category that does not exist yet is created for you. Existing products are not changed.</div>' +
    '<label for="imp-file">Excel file</label><input id="imp-file" type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv">' +
    '<div class="form-grid" style="margin-top:4px">' +
      '<div><label for="imp-cat">Category for rows without one</label><select id="imp-cat"><option value="' + DEF + '">Imported (new category)</option>' + D().categories.map(k => '<option value="' + k.id + '">' + esc(k.name) + '</option>').join('') + '</select></div>' +
      '<div><label for="imp-stock">Starting stock for each product</label><input id="imp-stock" type="number" inputmode="numeric" min="0" step="1" value="100"></div>' +
    '</div>' +
    '<div id="imp-out" class="imp-out" hidden></div>' +
    '<div id="imp-err" class="error" hidden></div>' +
    '<div class="actions"><button class="btn btn-ghost" id="imp-cancel">Cancel</button><button class="btn btn-primary" id="imp-go" disabled>Import</button></div>', 'wide');
  const out = $('#imp-out', o), err = $('#imp-err', o), go = $('#imp-go', o);
  const showErr = m => { err.textContent = m; err.hidden = !m; };
  const refresh = () => { go.disabled = !ready.length; go.textContent = ready.length ? 'Import ' + ready.length + ' product' + (ready.length > 1 ? 's' : '') : 'Import'; };
  /* category an item will land in: its own (from the file) or the fallback chosen in the dropdown */
  const fallbackName = () => { const v = $('#imp-cat', o).value; if (v === DEF) return 'Imported'; const k = D().categories.find(c => c.id === v); return k ? k.name : 'Imported'; };
  const catOf = it => it.category || fallbackName();
  const newCats = () => {
    const have = new Set(D().categories.map(c => catKey(c.name))), seen = new Set(), made = [];
    ready.forEach(it => { const n = catOf(it), k = catKey(n); if (!have.has(k) && !seen.has(k)) { seen.add(k); made.push(n); } });
    return made;
  };
  const render = () => {
    if (!ready.length && !skippedDup.length && !bad.length) return;
    const nc = newCats();
    out.hidden = false;
    out.innerHTML = '<div class="imp-sum"><span class="badge stk-in">' + ready.length + ' ready to add</span>' +
      (nc.length ? ' <span class="badge stk-in">' + nc.length + ' new categor' + (nc.length > 1 ? 'ies' : 'y') + '</span>' : '') +
      (skippedDup.length ? ' <span class="badge stk-out">' + skippedDup.length + ' already exist (skipped)</span>' : '') +
      (bad.length ? ' <span class="badge stk-out">' + bad.length + ' invalid (skipped)</span>' : '') + '</div>' +
      (nc.length ? '<div class="small muted" style="margin-top:6px">Will create: ' + nc.slice(0, 8).map(n => '<b>' + esc(n) + '</b>').join(', ') + (nc.length > 8 ? ', …' : '') + '</div>' : '') +
      (ready.length ? '<div class="table-wrap"><table><thead><tr><th>Product Name</th><th>Category</th><th>Description</th><th class="num">Price</th></tr></thead><tbody>' +
        ready.slice(0, 5).map(it => '<tr><td><b>' + esc(it.name) + '</b></td><td>' + esc(catOf(it)) + '</td><td class="desc">' + esc(it.description) + '</td><td class="num">' + peso(it.price) + '</td></tr>').join('') +
        (ready.length > 5 ? '<tr><td colspan="4" class="small muted">…and ' + (ready.length - 5) + ' more</td></tr>' : '') + '</tbody></table></div>' : '') +
      (bad.length ? '<div class="small muted" style="margin-top:6px">Skipped rows: ' + bad.slice(0, 6).map(b => 'row ' + b.line + ' (' + b.why + ')').join(', ') + (bad.length > 6 ? ', …' : '') + '</div>' : '');
  };
  $('#imp-cancel', o).onclick = () => closeModal(o);
  $('#imp-cat', o).onchange = () => render();
  $('#imp-file', o).onchange = async e => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    ready = []; skippedDup = []; bad = []; out.hidden = true; showErr(''); refresh();
    try {
      const r = await ProductImport.parseFile(f);
      hasCat = r.hasCategory;
      const seen = new Set(D().products.map(p => p.name.trim().toLowerCase()));
      r.items.forEach(it => { const k = it.name.toLowerCase(); if (seen.has(k)) skippedDup.push(it); else { seen.add(k); ready.push(it); } });
      bad = r.bad;
      if (!ready.length && !skippedDup.length && !bad.length) { showErr('No products were found in this file.'); return; }
      render(); refresh();
    } catch (ex) { showErr(ex && ex.message ? ex.message : 'Could not read this file.'); }
  };
  go.onclick = () => {
    const stock = $('#imp-stock', o).value.trim() === '' ? 0 : parseInt($('#imp-stock', o).value, 10);
    if (isNaN(stock) || stock < 0) { showErr('Enter a valid starting stock.'); return; }
    /* find or create the category for every product (case/space-insensitive match on the name) */
    const catId = new Map(D().categories.map(c => [catKey(c.name), c.id]));
    let createdCats = 0;
    const idFor = name => {
      const k = catKey(name); if (catId.has(k)) return catId.get(k);
      const id = 'c-' + Store.uid() + createdCats; createdCats++;
      D().categories.push({ id, name: String(name).replace(/\s+/g, ' ').trim() }); catId.set(k, id); return id;
    };
    const sku = new Set(D().products.map(p => p.sku.toLowerCase())), bcs = new Set(D().products.map(p => p.barcode));
    let seq = D().counters.product;
    ready.forEach(it => {
      let n = seq + 1;
      while (sku.has(('BUT-' + pad(n, 4)).toLowerCase()) || bcs.has(ean13(n))) n++;
      seq = n;
      const s = 'BUT-' + pad(n, 4), bc = ean13(n); sku.add(s.toLowerCase()); bcs.add(bc);
      D().products.push({ id: 'p' + Store.uid(), sku: s, barcode: bc, name: it.name, category: idFor(catOf(it)), price: it.price, cost: 0, stock,
        description: it.description, allergens: detectAllergens(it.description), hc: false, priceHot: undefined, priceCold: undefined });
    });
    D().counters.product = seq;
    Store.save(); closeModal(o);
    toast(ready.length + ' product' + (ready.length > 1 ? 's' : '') + ' added' + (createdCats ? ', ' + createdCats + ' new categor' + (createdCats > 1 ? 'ies' : 'y') + ' created' : ''));
    if (onDone) onDone();
  };
}
