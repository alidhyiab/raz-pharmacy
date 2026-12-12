/* RAZ web — core: Supabase client, session, layout, router and shared helpers. */
(() => {
  const C = window.RAZ_CONFIG;
  const sb = supabase.createClient(C.url, C.key, { auth: { persistSession: true, autoRefreshToken: true } });
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const R = (window.RAZ = { sb, $, $$, views: {}, me: null, st: null });

  /* ---------- text & numbers ---------- */
  R.esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  R.n = v => (v === null || v === undefined || v === '' ? '—' : nf.format(+v));
  R.money = v => (v === null || v === undefined ? '—' : nf.format(Math.round(+v)) + ' د.ع');
  R.d = v => (v ? String(v).slice(0, 10) : '—');
  R.dt = v => { if (!v) return '—'; const d = new Date(v); return d.toLocaleDateString('en-CA') + ' ' + d.toTimeString().slice(0, 5); };
  R.today = () => new Date().toLocaleDateString('en-CA');
  R.addDays = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA'); };
  R.daysTo = d => Math.round((new Date(d + 'T00:00:00') - new Date(R.today() + 'T00:00:00')) / 864e5);
  R.pname = p => p ? (p.trade_name + (p.strength ? ' ' + p.strength : '')) : '';
  R.roundStep = (v, s) => (s > 0 ? Math.round(v / s) * s : Math.round(v));
  R.expTag = d => {
    const n = R.daysTo(d);
    const c = n <= 0 ? 't-crit' : n <= 30 ? 't-crit' : n <= 60 ? 't-warn' : n <= 90 ? 't-yel' : 't-ok';
    return `<span class="tag ${c}">${R.d(d)}</span>`;
  };
  R.METHOD = { cash: 'نقدي', credit: 'آجل', wallet: 'محفظة', transfer: 'حوالة', balance: 'رصيد' };
  R.ROLE = { owner: 'المالك', pharmacist: 'صيدلاني', storekeeper: 'أمين مخزن', cashier: 'كاشير' };

  /* ---------- feedback ---------- */
  R.toast = (text, type = 'ok', ms = 3800) => {
    const d = document.createElement('div'); d.className = 'msg ' + type; d.innerHTML = R.icon({ ok: 'circle-check', err: 'circle-x', warn: 'triangle-alert' }[type] || 'info') + '<span></span>'; d.lastChild.textContent = text;
    $('#toast').appendChild(d); setTimeout(() => d.remove(), ms);
  };
  R.err = e => {
    let m = e?.message || e?.error_description || e?.error || String(e);
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) m = 'لا اتصال بالإنترنت أو بالخادم. أعد المحاولة';
    if (/JWT expired|invalid JWT/i.test(m)) m = 'انتهت الجلسة، سجّل الدخول من جديد';
    if (/duplicate key/i.test(m)) m = 'القيمة موجودة مسبقاً (مكررة)';
    if (/violates foreign key/i.test(m)) m = 'لا يمكن الحذف: مرتبط بسجلات أخرى';
    if (/row-level security|permission denied/i.test(m)) m = 'ليست لديك صلاحية لهذا الإجراء';
    R.toast(m, 'err', 7000); return null;
  };
  R.modal = html => {
    const m = $('#modal');
    if (!html) { R.stopCamera(); m.innerHTML = ''; return; }
    m.innerHTML = `<div class="modal" data-close><div class="sheet" role="dialog" aria-modal="true">${html}</div></div>`;
    const f = m.querySelector('[autofocus],input,select,textarea'); f && f.focus();
    return m.querySelector('.sheet');
  };
  document.addEventListener('click', e => {
    const c = e.target.closest('[data-close]');
    if (c && (e.target === c || e.target.closest('[data-close-btn]'))) R.modal('');
  });
  R.confirm = (text, okLabel = 'تأكيد', danger = false) => new Promise(res => {
    const s = R.modal(`<h2>${R.esc(text)}</h2><div class="actions"><button class="btn ${danger ? 'd' : 'p'}" id="cfYes">${R.esc(okLabel)}</button><button class="btn" id="cfNo">رجوع</button></div>`);
    s.querySelector('#cfYes').onclick = () => { R.modal(''); res(true); };
    s.querySelector('#cfNo').onclick = () => { R.modal(''); res(false); };
  });
  R.ask = (title, fields, okLabel = 'حفظ') => new Promise(res => {
    const s = R.modal(`<h2>${R.esc(title)}</h2><form class="form" id="askF">${fields}<div class="actions full"><button class="btn p">${R.esc(okLabel)}</button><button class="btn" type="button" data-close-btn>إلغاء</button></div></form>`);
    s.querySelector('#askF').onsubmit = e => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); $$('input[type=checkbox]', e.target).forEach(c => { d[c.name] = c.checked; }); R.modal(''); res(d); };
  });

  /* ---------- data ---------- */
  R.rpc = async (fn, args = {}) => { const { data, error } = await sb.rpc(fn, args); if (error) throw error; return data; };
  R.q = async query => { const { data, error } = await query; if (error) throw error; return data; };
  R.can = c => !!R.me?.caps?.includes(c);
  R.busy = async (btn, fn) => {
    if (btn) btn.disabled = true;
    try { return await fn(); } catch (e) { R.err(e); } finally { if (btn) btn.disabled = false; }
  };
  R.cache = {};
  R.list = async (tbl, sel = '*', order = 'name') => {
    if (!R.cache[tbl]) R.cache[tbl] = await R.q(sb.from(tbl).select(sel).order(order));
    return R.cache[tbl];
  };
  R.forget = (...t) => t.forEach(x => delete R.cache[x]);
  R.opts = (rows, sel, label = r => r.name, empty) =>
    (empty !== undefined ? `<option value="">${R.esc(empty)}</option>` : '') +
    rows.map(r => `<option value="${r.id}" ${r.id === sel ? 'selected' : ''}>${R.esc(label(r))}</option>`).join('');
  R.loadSettings = async () => { R.st = await R.q(sb.from('settings').select('*').eq('id', 1).single()); return R.st; };

  /* ---------- barcode ---------- */
  const GSC = '\x1d';
  const AI = { '00': [18, 18], '01': [14, 14], '02': [14, 14], '10': [0, 20], '11': [6, 6], '13': [6, 6], '15': [6, 6], '17': [6, 6], '21': [0, 20], '30': [0, 8], '240': [0, 30], '710': [0, 20], '711': [0, 20], '712': [0, 20], '713': [0, 20], '714': [0, 20] };
  R.validGtin = c => {
    if (!/^\d+$/.test(c) || ![8, 12, 13, 14].includes(c.length)) return false;
    let t = 0; [...c.slice(0, -1)].reverse().forEach((ch, i) => { t += +ch * (i % 2 === 0 ? 3 : 1); });
    return (10 - t % 10) % 10 === +c.slice(-1);
  };
  const gsDate = v => {
    if (!/^\d{6}$/.test(v || '')) return null;
    const y = 2000 + +v.slice(0, 2), m = +v.slice(2, 4); let d = +v.slice(4);
    if (m < 1 || m > 12) return null;
    if (d === 0) d = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };
  R.parseCode = raw => {
    let s = String(raw || '').trim().replace(/<GS>/gi, GSC);
    for (const p of [']d2', ']C1', ']Q3', ']e0']) if (s.startsWith(p)) { s = s.slice(3); break; }
    s = s.replace(/^\x1d+/, '');
    const out = { raw: s, key: s, kind: 'other' };
    if (/^\d+$/.test(s) && [8, 12, 13, 14].includes(s.length)) return R.validGtin(s) ? { ...out, key: s.padStart(14, '0'), kind: 'gtin' } : out;
    let f = null;
    if (s.startsWith('(')) { f = {}; for (const m of s.matchAll(/\((\d{2,4})\)([^(]*)/g)) f[m[1]] = m[2]; }
    else if (/^01\d{14}/.test(s)) {
      f = {}; let i = 0;
      while (i < s.length) {
        if (s[i] === GSC) { i++; continue; }
        const ai = [s.slice(i, i + 2), s.slice(i, i + 3)].find(a => AI[a]); if (!ai) { f = null; break; }
        i += ai.length; const [fx, mx] = AI[ai]; let v;
        if (fx) { v = s.slice(i, i + fx); i += fx; } else { let e = s.indexOf(GSC, i); if (e < 0) e = s.length; v = s.slice(i, Math.min(e, i + mx)); i += v.length; }
        f[ai] = v;
      }
    }
    if (f && f['01']) return { ...out, key: f['01'], kind: 'gs1', batch: f['10'] || null, expiry: gsDate(f['17']) };
    return out;
  };
  R.showCode = k => (/^0\d{13}$/.test(k) ? k.slice(1) : k);
  /* finds a product from any scanned code: product barcode, batch label, or the guide */
  R.findByCode = async raw => {
    const c = R.parseCode(raw);
    const keys = [...new Set([c.key, c.raw, R.showCode(c.key)])];
    const pb = await R.q(sb.from('product_barcodes').select('barcode,product_id,unit_id').in('barcode', keys).limit(1));
    if (pb.length) return { ...c, product_id: pb[0].product_id, unit_id: pb[0].unit_id };
    const bl = await R.q(sb.from('batches').select('id,product_id,batch_no,expiry').eq('label_code', c.raw).limit(1));
    if (bl.length) return { ...c, product_id: bl[0].product_id, batch_id: bl[0].id, batch: bl[0].batch_no, expiry: bl[0].expiry };
    if (c.batch) {
      const bb = await R.q(sb.from('batches').select('id,product_id').eq('batch_no', c.batch).limit(5));
      if (bb.length === 1) return { ...c, product_id: bb[0].product_id, batch_id: bb[0].id };
    }
    return c;
  };

  /* ---------- camera ---------- */
  let stream = null, stopFlag = false;
  R.stopCamera = () => { stopFlag = true; if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } const l = $('#camLayer'); if (l) l.remove(); };
  R.scanCamera = async onCode => {
    if (!navigator.mediaDevices?.getUserMedia) return R.toast('هذا المتصفح لا يدعم الكاميرا', 'warn');
    // the camera opens in its own layer, above any open window, so that window (and what is typed in it) stays
    R.stopCamera();
    const layer = document.createElement('div'); layer.id = 'camLayer'; layer.className = 'modal'; layer.style.zIndex = 60;
    layer.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" style="max-width:560px"><div class="tot"><h2>وجّه الكاميرا إلى الباركود</h2><button class="iconbtn" type="button" id="camX" aria-label="إغلاق">${R.icon('x', 's')}</button></div>
      <div style="position:relative"><video id="camv" playsinline muted style="width:100%;border-radius:12px;background:#000;display:block"></video>
      <div style="position:absolute;inset:18% 10%;border:3px solid var(--acc);border-radius:14px;box-shadow:0 0 0 999px rgb(0 0 0/.25);pointer-events:none"></div></div>
      <div class="actions"><span class="note" style="flex:1">يقرأ الباركود العادي والرمز المربع. قرّب العلبة حتى يملأ الباركود الإطار.</span><button class="btn" type="button" id="camFlip">${R.icon('refresh-cw', 's')}تبديل الكاميرا</button></div></div>`;
    document.body.appendChild(layer);
    layer.querySelector('#camX').onclick = () => R.stopCamera();
    layer.onclick = e => { if (e.target === layer) R.stopCamera(); };
    R._camFacing = R._camFacing || 'environment';
    layer.querySelector('#camFlip').onclick = () => { R._camFacing = R._camFacing === 'environment' ? 'user' : 'environment'; R.scanCamera(onCode); };
    stopFlag = false;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: R._camFacing, width: { ideal: 1280 } } }); }
    catch (e) { R.stopCamera(); return R.toast('لم يُسمح باستعمال الكاميرا. اسمح بها من إعدادات المتصفح.', 'warn'); }
    const v = $('#camv'); if (!v) return R.stopCamera();
    v.srcObject = stream; await v.play().catch(() => {});
    const done = code => { R.stopCamera(); if (navigator.vibrate) navigator.vibrate(80); R.toast('قُرئ الباركود: ' + code.replace(/\x1d/g, ' ').slice(0, 40)); onCode(code); };
    if ('BarcodeDetector' in window) {
      const want = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'data_matrix', 'qr_code'];
      let fm = want; try { fm = (await BarcodeDetector.getSupportedFormats()).filter(x => want.includes(x)); } catch (e) { /* */ }
      const det = new BarcodeDetector({ formats: fm.length ? fm : want });
      const tick = async () => {
        if (stopFlag || !document.body.contains(v)) return R.stopCamera();
        try { const c = await det.detect(v); if (c.length) return done(c[0].rawValue); } catch (e) { /* frame not ready */ }
        setTimeout(tick, 200);
      };
      return tick();
    }
    const Z = window.ZXing; if (!Z) return R.toast('تعذّر تحميل قارئ الكاميرا', 'err');
    const hints = new Map(); hints.set(Z.DecodeHintType.TRY_HARDER, true);
    const reader = new Z.MultiFormatReader(); reader.setHints(hints);
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
    const tick = () => {
      if (stopFlag || !document.body.contains(v)) return R.stopCamera();
      if (v.videoWidth) {
        canvas.width = v.videoWidth; canvas.height = v.videoHeight; ctx.drawImage(v, 0, 0);
        try {
          const res = reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(canvas))));
          if (res) return done(res.getText());
        } catch (e) { /* not in this frame */ }
      }
      setTimeout(tick, 250);
    };
    tick();
  };
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-cam]'); if (!b) return;
    const inp = $(b.dataset.cam);
    R.scanCamera(code => {
      if (!inp) return;
      inp.value = code; inp.dispatchEvent(new Event('input', { bubbles: true }));
      if (!b.hasAttribute('data-fill-only') && inp.form) inp.form.requestSubmit();
    });
  });

  /* ---------- printing ---------- */
  R.print = html => {
    $('#printarea').innerHTML = html; document.body.classList.add('printing');
    setTimeout(() => { window.print(); document.body.classList.remove('printing'); }, 120);
  };

  /* ---------- icons & theme ---------- */
  R.icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(window.RAZ_ICONS || {})[n] || ''}</svg>`;
  const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* */ } } };
  R.theme = () => document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  R.setTheme = t => {
    document.documentElement.dataset.theme = t; store.set('raz-theme', t);
    $$('.themesw button').forEach(b => b.classList.toggle('on', b.dataset.theme === t));
    const m = $('meta[name=theme-color]'); if (m) m.content = t === 'dark' ? '#0A1311' : '#F3F6F5';
  };
  if (store.get('raz-theme')) document.documentElement.dataset.theme = store.get('raz-theme');

  /* ---------- navigation ---------- */
  const NAV = [
    ['home', 'الرئيسية', null, 'house', 'عام'], ['pos', 'نقطة البيع', 'sell', 'scan-barcode', 'عام'], ['sales', 'المبيعات', 'sell', 'receipt', 'عام'],
    ['alerts', 'التنبيهات', null, 'bell', 'عام'],
    ['products', 'الأصناف', null, 'package', 'المخزون'], ['guide', 'الدليل الدوائي', null, 'book-open', 'المخزون'],
    ['purchases', 'المشتريات', 'purchase', 'shopping-cart', 'المخزون'], ['stock', 'المخازن والجرد', 'stock_ops', 'warehouse', 'المخزون'],
    ['labels', 'الملصقات', 'labels', 'tag', 'المخزون'],
    ['customers', 'الزبائن', null, 'users', 'الحسابات'], ['suppliers', 'الموردون', 'manage_suppliers', 'truck', 'الحسابات'],
    ['shift', 'الوردية والمصاريف', 'shift', 'clock', 'الحسابات'], ['treasury', 'الخزينة', 'treasury', 'wallet', 'الحسابات'],
    ['reports', 'التقارير', ['reports_stock', 'reports_finance'], 'chart-column', 'الحسابات'],
    ['settings', 'الإعدادات', 'settings', 'settings', 'النظام'], ['users', 'المستخدمون', 'users', 'user-cog', 'النظام'],
    ['account', 'حسابي', null, 'circle-user', 'النظام'],
  ];
  const allowed = cap => !cap || (Array.isArray(cap) ? cap.some(R.can) : R.can(cap));
  R.go = h => { location.hash = '#/' + h; };
  R.route = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || 'home').split('/').filter(Boolean);
  R.alertCount = 0;
  R.online = navigator.onLine;

  const netChip = () => R.online
    ? `<span class="netchip" title="البيانات محفوظة في السحابة"><span class="dot"></span>متصل</span>`
    : `<span class="netchip off" title="لا اتصال بالإنترنت"><span class="dot"></span>غير متصل</span>`;
  const updateNet = () => { R.online = navigator.onLine; const c = $('#netChip'); if (c) c.innerHTML = netChip(); const s = $('#syncBox'); if (s) s.innerHTML = syncBox(); };
  const syncBox = () => R.online
    ? `<b><span class="dot"></span>متصل بالسحابة</b><span>كل العمليات محفوظة على Supabase</span>`
    : `<b><span class="dot off"></span>لا يوجد إنترنت</b><span>النسخة السحابية تحتاج اتصالاً. نسخة الحاسوب ستعمل بدونه.</span>`;
  window.addEventListener('online', () => { updateNet(); R.toast('عاد الاتصال بالإنترنت'); });
  window.addEventListener('offline', () => { updateNet(); R.toast('انقطع الإنترنت', 'warn'); });

  const layout = () => {
    const links = NAV.filter(n => allowed(n[2]));
    let grp = '';
    const side = links.map(n => {
      const g = n[4] !== grp ? `<div class="navgrp">${n[4]}</div>` : ''; grp = n[4];
      return `${g}<a class="nav" href="#/${n[0]}" data-nav="${n[0]}">${R.icon(n[3])}<span class="t">${n[1]}</span>${n[0] === 'alerts' ? '<span class="pill" id="alertPill" hidden></span>' : ''}</a>`;
    }).join('');
    const nm = R.me.display_name || R.me.username;
    $('#app').innerHTML = `<div class="app">
      <aside class="side">
        <div class="brand"><span class="logo">${R.icon('pill', 'l')}</span><div><b>RAZ</b><small>${R.esc(R.st?.name || 'إدارة الصيدلية')}</small></div></div>
        ${side}
        <div class="sidefoot"><div class="syncbox" id="syncBox">${syncBox()}</div>
          <div class="me"><span class="avatar">${R.esc(nm.replace(/^د\.\s*/, '').trim().charAt(0))}</span><div><b>${R.esc(nm)}</b><small>${R.ROLE[R.me.role] || ''}</small></div>
            <button class="iconbtn" id="logout" title="تسجيل الخروج" aria-label="تسجيل الخروج">${R.icon('log-out', 's')}</button></div></div>
      </aside>
      <div class="content">
        <header class="topbar">
          <button class="search" id="cmdBtn" aria-label="بحث شامل">${R.icon('search', 's')}<span>ابحث عن صنف، زبون، فاتورة أو صفحة…</span><span class="kbd">Ctrl K</span></button>
          <div class="themesw" role="group" aria-label="الثيم">
            <button data-theme="light" title="الثيم الطبي الفاتح" aria-label="الثيم الفاتح">${R.icon('sun', 's')}</button>
            <button data-theme="dark" title="الثيم الداكن" aria-label="الثيم الداكن">${R.icon('moon', 's')}</button></div>
          <span id="netChip">${netChip()}</span>
          ${allowed('sell') ? `<a class="btn p" href="#/pos">${R.icon('plus', 's')}بيع جديد</a>` : ''}
        </header>
        <main id="view"></main>
      </div></div>
      <nav class="bottom">${[['home', 'house', 'الرئيسية'], ['pos', 'scan-barcode', 'بيع'], ['products', 'package', 'الأصناف'], ['alerts', 'bell', 'التنبيهات'], ['menu', 'menu', 'المزيد']]
        .filter(x => x[0] === 'menu' || allowed((NAV.find(n => n[0] === x[0]) || [])[2]))
        .map(x => `<a href="#/${x[0]}" data-nav="${x[0]}">${R.icon(x[1])}${x[2]}</a>`).join('')}</nav>`;
    $('#logout').onclick = async () => { await sb.auth.signOut(); location.hash = ''; location.reload(); };
    $$('.themesw button').forEach(b => { b.onclick = () => R.setTheme(b.dataset.theme); });
    R.setTheme(R.theme());
    $('#cmdBtn').onclick = () => R.cmdk();
  };
  R.views.menu = async v => {
    v.innerHTML = `<div class="top"><h1>القائمة</h1></div><div class="list">${NAV.filter(n => allowed(n[2])).map(n => `<a class="res" href="#/${n[0]}"><span class="actions">${R.icon(n[3])}<b>${n[1]}</b></span>${R.icon('chevron-left', 's')}</a>`).join('')}
      <button class="res" id="lo2"><span class="actions">${R.icon('log-out')}<b>تسجيل الخروج</b></span></button></div>`;
    $('#lo2').onclick = async () => { await sb.auth.signOut(); location.reload(); };
  };

  /* ---------- command palette (Ctrl+K) ---------- */
  R.cmdk = () => {
    const pages = NAV.filter(n => allowed(n[2]));
    const sh = R.modal(`<div class="q">${R.icon('search')}<input id="cq" placeholder="اكتب اسم صنف أو زبون أو رقم فاتورة أو صفحة…" autocomplete="off"><span class="kbd">Esc</span></div><div class="r" id="cr"></div>`);
    sh.classList.add('cmdk');
    const q = sh.querySelector('#cq'), r = sh.querySelector('#cr'); let items = [], sel = 0, t;
    const draw = () => {
      let g = '';
      r.innerHTML = items.map((it, i) => { const h = it.g !== g ? `<div class="grp">${it.g}</div>` : ''; g = it.g;
        return `${h}<a class="it ${i === sel ? 'sel' : ''}" href="${it.href}" data-i="${i}">${R.icon(it.ic)}<span>${R.esc(it.t)}</span><small>${R.esc(it.s || '')}</small></a>`; }).join('') || '<div class="empty">لا نتائج</div>';
    };
    const run = async () => {
      const s = q.value.trim(); const low = s.toLowerCase();
      items = pages.filter(n => !s || n[1].includes(s)).slice(0, s ? 6 : 8).map(n => ({ g: 'الصفحات', t: n[1], ic: n[3], href: '#/' + n[0] }));
      sel = 0; draw();
      if (s.length < 2) return;
      const like = `%${s.replace(/[%_,()]/g, ' ').replace(/[iy]/gi, '_')}%`;
      const [ps, cs, ss] = await Promise.all([
        sb.from('products').select('id,trade_name,strength,generic_name').or(`trade_name.ilike.${like},generic_name.ilike.${like}`).limit(6),
        sb.from('customers').select('id,name,phone').or(`name.ilike.${like},phone.ilike.${like}`).limit(4),
        /\d/.test(s) ? sb.from('sales').select('id,number,total').ilike('number', `%${s}%`).limit(4) : Promise.resolve({ data: [] }),
      ]);
      if (q.value.trim() !== s) return;
      items = items.concat((ps.data || []).map(p => ({ g: 'الأصناف', t: R.pname(p), s: p.generic_name, ic: 'package', href: '#/products/' + p.id })),
        (cs.data || []).map(c => ({ g: 'الزبائن', t: c.name, s: c.phone, ic: 'users', href: '#/customers/' + c.id })),
        (ss.data || []).map(x => ({ g: 'الفواتير', t: x.number, s: R.money(x.total), ic: 'receipt', href: '#/sales/' + x.id })));
      draw();
    };
    q.oninput = () => { clearTimeout(t); t = setTimeout(() => run().catch(() => {}), 180); };
    q.onkeydown = e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, items.length - 1); draw(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); draw(); }
      if (e.key === 'Enter' && items[sel]) { e.preventDefault(); R.modal(''); location.hash = items[sel].href; }
    };
    r.onclick = () => R.modal('');
    run();
  };

  let token = 0;
  const skeleton = '<div class="skel"><i style="width:30%;height:28px"></i><div class="grid4"><i class="h"></i><i class="h"></i><i class="h"></i><i class="h"></i></div><i class="h" style="height:260px"></i></div>';
  R.render = async () => {
    if (!R.me) return;
    const [name, ...args] = R.route();
    const item = NAV.find(n => n[0] === name);
    $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === name));
    const v = $('#view'); const my = ++token; R.stopCamera(); R.modal('');
    if (item && !allowed(item[2])) { v.innerHTML = `<div class="empty">${R.icon('lock')}ليست لديك صلاحية لهذه الصفحة</div>`; return; }
    const fn = R.views[name];
    if (!fn) { v.innerHTML = `<div class="empty">${R.icon('circle-x')}الصفحة غير موجودة</div>`; return; }
    v.innerHTML = skeleton;
    v.style.animation = 'none'; void v.offsetWidth; v.style.animation = '';
    try { await fn(v, args, () => my === token); window.scrollTo(0, 0); }
    catch (e) { if (my === token) { v.innerHTML = `<div class="empty">${R.icon('triangle-alert')}تعذّر عرض الصفحة</div>`; R.err(e); } }
  };
  R.refresh = () => R.render();
  R.updatePill = async () => {
    try {
      const a = await R.rpc('alerts');
      R.alerts = a;
      const n = ['expired', 'near', 'out', 'low', 'overdue', 'supplier'].reduce((t, k) => t + (a[k]?.length || 0), 0);
      const p = $('#alertPill'); if (p) { p.hidden = !n; p.textContent = n; }
    } catch (e) { /* silent */ }
  };

  /* ---------- login / bootstrap ---------- */
  const loginScreen = async () => {
    let first = false;
    try { first = !(await R.rpc('has_owner')); } catch (e) { /* offline: show login */ }
    $('#app').innerHTML = `<div class="login">
      <section class="hero"><div class="brand" style="padding:0"><span class="logo">${R.icon('pill', 'l')}</span><div><b style="color:#fff">RAZ</b><small style="color:#A9C4BB">إدارة الصيدلية</small></div></div>
        <div><h2>صيدليتك كلها في مكان واحد — من الرف إلى الربح.</h2><p>بيع بالباركود، صلاحيات ووجبات، مشتريات وموردون، تنبيهات ذكية وتقارير دقيقة، من الحاسوب أو الهاتف.</p></div>
        <div class="feats"><div>${R.icon('scan-barcode')}بيع سريع بالباركود والرمز المربع</div><div>${R.icon('shield-check')}صلاحيات لكل موظف وسجل لكل عملية</div><div>${R.icon('cloud-check')}بياناتك محفوظة في السحابة</div></div></section>
      <section class="side2"><div class="card">
      <div><h1 style="font-size:24px">${first ? 'أهلاً بك في RAZ' : 'تسجيل الدخول'}</h1><div class="sub">${first ? 'أنشئ حساب المالك للبدء. بعده تضيف الموظفين من صفحة المستخدمين.' : 'ادخل باسم المستخدم وكلمة المرور'}</div></div>
      <form class="stack" id="lf">
        ${first ? `<label>اسمك الظاهر<input name="display_name" required placeholder="مثلاً: د. علي"></label>` : ''}
        <label>اسم المستخدم<input name="username" required autocomplete="username" dir="ltr" placeholder="${first ? 'owner' : ''}" pattern="[A-Za-z0-9._-]{3,30}" title="3 إلى 30 حرفاً إنجليزياً أو أرقاماً"></label>
        <label>كلمة المرور<input name="password" type="password" required autocomplete="${first ? 'new-password' : 'current-password'}" minlength="${first ? 8 : 1}" dir="ltr"></label>
        ${first ? `<label>أعد كلمة المرور<input name="password2" type="password" required minlength="8" dir="ltr"></label>` : ''}
        <button class="btn p" style="min-height:48px">${first ? 'إنشاء حساب المالك والدخول' : 'دخول'}</button>
      </form>
      <div class="themesw" style="margin:0 auto"><button data-theme="light" aria-label="الثيم الفاتح">${R.icon('sun', 's')}</button><button data-theme="dark" aria-label="الثيم الداكن">${R.icon('moon', 's')}</button></div>
      </div></section></div>`;
    $$('.themesw button').forEach(b => { b.onclick = () => R.setTheme(b.dataset.theme); }); R.setTheme(R.theme());
    $('#lf').onsubmit = async e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target)); const btn = e.target.querySelector('button');
      const u = f.username.trim().toLowerCase();
      await R.busy(btn, async () => {
        if (first) {
          if (f.password !== f.password2) throw new Error('كلمتا المرور غير متطابقتين');
          const r = await fetch(C.url + '/functions/v1/admin-users', {
            method: 'POST', headers: { 'Content-Type': 'application/json', apikey: C.key, Authorization: 'Bearer ' + C.key },
            body: JSON.stringify({ action: 'bootstrap', username: u, password: f.password, display_name: f.display_name }),
          }).then(x => x.json());
          if (r.error) throw new Error(r.error);
        }
        const { error } = await sb.auth.signInWithPassword({ email: `${u}@${C.domain}`, password: f.password });
        if (error) throw new Error(/Invalid login/i.test(error.message) ? 'اسم المستخدم أو كلمة المرور غير صحيحة' : error.message);
        await start();
      });
    };
  };

  const start = async () => {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return loginScreen();
    try { R.me = await R.rpc('whoami'); } catch (e) { R.err(e); }
    if (!R.me) { await sb.auth.signOut(); R.toast('الحساب موقوف أو غير موجود', 'err'); return loginScreen(); }
    await R.loadSettings().catch(R.err);
    layout();
    await R.render();
    R.updatePill(); setInterval(R.updatePill, 5 * 60000);
    if (R.me.role === 'owner' && R.views.guideImportCheck) R.views.guideImportCheck();
  };
  window.addEventListener('hashchange', R.render);
  sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && R.me) { R.me = null; loginScreen(); } });

  /* keyboard */
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#camLayer')) { R.stopCamera(); return; }
    if (e.key === 'Escape' && $('#modal').innerHTML) { R.modal(''); return; }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'ن' || e.code === 'KeyK') && R.me) { e.preventDefault(); R.cmdk(); return; }
    if (e.altKey && (e.key === 'n' || e.key === 'ى' || e.code === 'KeyN')) { e.preventDefault(); R.go('pos'); }
    if ((e.key === 'F2' || e.key === '/') && !e.target.matches('input,textarea,select')) {
      const s = $('input.scan,input[type=search]'); if (s) { e.preventDefault(); s.focus(); }
    }
  });

  R.start = start;
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
