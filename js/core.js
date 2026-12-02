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
    const d = document.createElement('div'); d.className = 'msg ' + type; d.textContent = text;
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
  R.stopCamera = () => { stopFlag = true; if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } };
  R.scanCamera = async onCode => {
    if (!navigator.mediaDevices?.getUserMedia) return R.toast('هذا المتصفح لا يدعم الكاميرا', 'warn');
    R.modal(`<div class="tot"><h2>وجّه الكاميرا إلى الباركود</h2><button class="btn" type="button" data-close-btn>إغلاق</button></div>
      <video id="camv" playsinline muted style="width:100%;border-radius:10px;background:#000"></video>
      <p class="note">يقرأ الباركود العادي والرمز المربع ثنائي الأبعاد.</p>`);
    stopFlag = false;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); }
    catch (e) { R.modal(''); return R.toast('لم يُسمح باستعمال الكاميرا', 'warn'); }
    const v = $('#camv'); if (!v) return R.stopCamera();
    v.srcObject = stream; await v.play().catch(() => {});
    const done = code => { R.stopCamera(); R.modal(''); if (navigator.vibrate) navigator.vibrate(80); onCode(code); };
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

  /* ---------- navigation ---------- */
  const NAV = [
    ['home', 'الرئيسية', null], ['pos', 'نقطة البيع', 'sell'], ['sales', 'المبيعات', 'sell'],
    ['products', 'الأصناف', null], ['guide', 'الدليل الدوائي', null], ['purchases', 'المشتريات', 'purchase'],
    ['customers', 'الزبائن', null], ['suppliers', 'الموردون', 'manage_suppliers'],
    ['stock', 'المخزون', 'stock_ops'], ['alerts', 'التنبيهات', null], ['shift', 'الوردية والمصاريف', 'shift'],
    ['treasury', 'الخزينة', 'treasury'], ['reports', 'التقارير', ['reports_stock', 'reports_finance']],
    ['labels', 'الملصقات', 'labels'], ['settings', 'الإعدادات', 'settings'], ['users', 'المستخدمون', 'users'],
    ['account', 'حسابي', null],
  ];
  const allowed = cap => !cap || (Array.isArray(cap) ? cap.some(R.can) : R.can(cap));
  R.go = h => { location.hash = '#/' + h; };
  R.route = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || 'home').split('/').filter(Boolean);
  R.alertCount = 0;

  const layout = () => {
    const links = NAV.filter(n => allowed(n[2]));
    $('#app').innerHTML = `<div class="app">
      <aside class="side">
        <div class="brand"><img src="icon.svg" width="38" height="38" alt=""><div><b>RAZ</b><small>${R.esc(R.st?.name || 'إدارة الصيدلية')}</small></div></div>
        <div class="who">مرحباً <b>${R.esc(R.me.display_name || R.me.username)}</b> · ${R.ROLE[R.me.role] || ''}</div>
        ${links.map(n => `<a class="nav" href="#/${n[0]}" data-nav="${n[0]}">${n[1]}${n[0] === 'alerts' ? '<span class="pill" id="alertPill" hidden></span>' : ''}</a>`).join('')}
        <div class="sidefoot"><span>النسخة السحابية — البيانات على Supabase</span><button id="logout">تسجيل الخروج</button></div>
      </aside>
      <main id="view"></main></div>
      <nav class="bottom">${['home', 'pos', 'products', 'alerts', 'more'].filter(x => x === 'more' || allowed((NAV.find(n => n[0] === x) || [])[2]))
        .map(x => x === 'more' ? '<a href="#/menu" data-nav="menu">القائمة</a>' : `<a href="#/${x}" data-nav="${x}">${NAV.find(n => n[0] === x)[1]}</a>`).join('')}</nav>`;
    $('#logout').onclick = async () => { await sb.auth.signOut(); location.hash = ''; location.reload(); };
  };
  R.views.menu = async v => {
    v.innerHTML = `<div class="top"><h1>القائمة</h1></div><div class="list">${NAV.filter(n => allowed(n[2])).map(n => `<a class="res" href="#/${n[0]}"><b>${n[1]}</b><span>‹</span></a>`).join('')}
      <button class="res" id="lo2"><b>تسجيل الخروج</b></button></div>`;
    $('#lo2').onclick = async () => { await sb.auth.signOut(); location.reload(); };
  };

  let token = 0;
  R.render = async () => {
    if (!R.me) return;
    const [name, ...args] = R.route();
    const item = NAV.find(n => n[0] === name);
    $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === name));
    const v = $('#view'); const my = ++token; R.stopCamera(); R.modal('');
    if (item && !allowed(item[2])) { v.innerHTML = '<div class="msg err">ليست لديك صلاحية لهذه الصفحة</div>'; return; }
    const fn = R.views[name];
    if (!fn) { v.innerHTML = '<div class="empty">الصفحة غير موجودة</div>'; return; }
    v.innerHTML = '<div class="empty">جارٍ التحميل…</div>';
    try { await fn(v, args, () => my === token); window.scrollTo(0, 0); }
    catch (e) { if (my === token) { v.innerHTML = '<div class="msg err">تعذّر عرض الصفحة</div>'; R.err(e); } }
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
    $('#app').innerHTML = `<div class="login"><div class="card">
      <div class="brand" style="padding:0"><img src="icon.svg" width="44" height="44" alt=""><div><b style="color:var(--ink)">RAZ</b><small style="color:var(--mute)">إدارة الصيدلية — النسخة السحابية</small></div></div>
      ${first ? `<div class="msg ok">أول استعمال: أنشئ حساب المالك (المدير). بعده تضيف الموظفين من صفحة المستخدمين.</div>` : ''}
      <form class="stack" id="lf">
        ${first ? `<label>اسمك الظاهر<input name="display_name" required placeholder="مثلاً: د. علي"></label>` : ''}
        <label>اسم المستخدم<input name="username" required autocomplete="username" dir="ltr" placeholder="${first ? 'owner' : ''}" pattern="[A-Za-z0-9._-]{3,30}" title="3 إلى 30 حرفاً إنجليزياً أو أرقاماً"></label>
        <label>كلمة المرور<input name="password" type="password" required autocomplete="${first ? 'new-password' : 'current-password'}" minlength="${first ? 8 : 1}" dir="ltr"></label>
        ${first ? `<label>أعد كلمة المرور<input name="password2" type="password" required minlength="8" dir="ltr"></label>` : ''}
        <button class="btn p">${first ? 'إنشاء حساب المالك والدخول' : 'دخول'}</button>
      </form></div></div>`;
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
    if (e.key === 'Escape' && $('#modal').innerHTML) { R.modal(''); return; }
    if (e.altKey && (e.key === 'n' || e.key === 'ن')) { e.preventDefault(); R.go('pos'); }
    if (e.key === '/' && !e.target.matches('input,textarea,select')) {
      const s = $('input.scan,input[type=search]'); if (s) { e.preventDefault(); s.focus(); }
    }
  });

  R.start = start;
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
