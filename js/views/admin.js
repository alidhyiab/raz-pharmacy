/* RAZ web — reports, labels, settings, users, my account */
(() => {
  const R = window.RAZ, { sb, esc, $, $$ } = R;

  /* ================= reports ================= */
  const REPS = [
    ['income', 'قائمة الدخل (الأرباح والخسائر)', 'reports_finance'], ['daily', 'المبيعات اليومية', 'reports_finance'],
    ['profit_product', 'الربح حسب الصنف', 'reports_finance'], ['profit_category', 'الربح حسب الفئة', 'reports_finance'],
    ['profit_customer', 'الربح حسب الزبون', 'reports_finance'], ['profit_supplier', 'الربح حسب المورد', 'reports_finance'],
    ['profit_warehouse', 'الربح حسب المخزن', 'reports_finance'], ['top', 'الأكثر مبيعاً', 'reports_finance'],
    ['cashiers', 'أداء الكاشيرية', 'reports_finance'], ['purchases_supplier', 'المشتريات حسب المورد', 'reports_finance'],
    ['losses', 'التالف والتسويات', 'reports_finance'], ['stock', 'جرد المخزون الحالي', 'reports_stock'],
    ['expiry', 'الصلاحيات القريبة', 'reports_stock'], ['item', 'كارت صنف (حركة صنف)', 'reports_stock'], ['consignment', 'بضاعة الأمانة', 'reports_stock'],
  ];
  const COLS = { day: 'اليوم', invoices: 'الفواتير', cash: 'نقدي', credit: 'آجل', wallet: 'محفظة', discount: 'الخصم', returns: 'المرتجع', net: 'الصافي', label: 'البند', qty: 'الكمية',
    sales: 'المبيعات', cost: 'الكلفة', profit: 'الربح', margin: 'الهامش %', unit: 'الوحدة', average: 'متوسط الفاتورة', discounts: 'الخصومات', cancelled: 'ملغاة', total: 'المجموع',
    consignment: 'أمانة', category: 'الفئة', warehouse: 'المخزن', batch_no: 'الوجبة', expiry: 'الانتهاء', days_left: 'أيام متبقية', value: 'القيمة', at: 'الوقت', kind: 'النوع',
    balance: 'الرصيد', supplier: 'المورد', on_hand: 'الموجود', sold: 'المباع', owed: 'المستحق للمورد', note: 'ملاحظة' };
  const MONEY = ['cash', 'credit', 'wallet', 'discount', 'returns', 'net', 'sales', 'cost', 'profit', 'average', 'discounts', 'total', 'value', 'owed'];
  R.views.reports = async (v, [name], alive) => {
    const avail = REPS.filter(r => R.can(r[2]));
    const p = new URLSearchParams(location.hash.split('?')[1] || '');
    const cur = name || avail[0]?.[0];
    const d1 = p.get('d1') || R.today().slice(0, 8) + '01', d2 = p.get('d2') || R.today();
    const opts = {}; if (p.get('wh')) opts.wh = p.get('wh'); if (p.get('days')) opts.days = +p.get('days'); if (p.get('product')) opts.product = p.get('product');
    const whs = await R.list('warehouses');
    let data = null, prod = null;
    if (cur !== 'item' || opts.product) data = await R.rpc('report', { rname: cur, d1, d2, opts });
    if (opts.product) prod = await R.q(sb.from('products').select('trade_name,strength').eq('id', opts.product).single());
    if (!alive()) return;
    const rows = cur === 'income' ? (data?.rows || []) : (data || []);
    const keys = cur === 'income' ? ['label', 'value'] : rows.length ? Object.keys(rows[0]) : [];
    const fmt = (k, x) => x === null || x === undefined ? '—' : k === 'expiry' ? R.expTag(x) : k === 'at' ? R.dt(x) : k === 'day' ? R.d(x) : typeof x === 'boolean' ? (x ? 'نعم' : '') : MONEY.includes(k) ? R.n(Math.round(x)) : typeof x === 'number' ? R.n(x) : esc(x);
    const sums = keys.map(k => MONEY.includes(k) || ['qty', 'invoices'].includes(k) ? rows.reduce((t, r) => t + (+r[k] || 0), 0) : null);
    v.innerHTML = `<div class="top"><h1>التقارير</h1><div class="actions"><button class="btn" id="csvB">تصدير إلى Excel</button><button class="btn" onclick="window.print()">طباعة</button></div></div>
      <form class="toolbar" id="rf"><label>التقرير<select name="r">${avail.map(r => `<option value="${r[0]}" ${r[0] === cur ? 'selected' : ''}>${r[1]}</option>`).join('')}</select></label>
        ${!['stock', 'consignment', 'expiry'].includes(cur) ? `<label>من<input type="date" name="d1" value="${d1}"></label><label>إلى<input type="date" name="d2" value="${d2}"></label>` : ''}
        ${['stock', 'expiry'].includes(cur) ? `<label>المخزن<select name="wh">${R.opts(whs, opts.wh, w => w.name, 'الكل')}</select></label>` : ''}
        ${cur === 'expiry' ? `<label>خلال (يوم)<input type="number" name="days" value="${opts.days || 180}" min="1"></label>` : ''}
        ${cur === 'item' ? `<input type="hidden" name="product" value="${opts.product || ''}"><button class="btn" type="button" id="pickP">${prod ? esc(R.pname(prod)) : 'اختر الصنف'}</button>` : ''}
        <button class="btn p">عرض</button></form>
      <h2>${esc(REPS.find(r => r[0] === cur)?.[1] || '')} <span class="small">${!['stock', 'consignment', 'expiry'].includes(cur) ? d1 + ' → ' + d2 : R.today()}</span></h2>
      ${cur === 'item' && !opts.product ? '<div class="empty">اختر الصنف لعرض حركته</div>' : `<div class="tbl"><table id="rt"><tr>${keys.map(k => `<th class="${typeof rows[0]?.[k] === 'number' ? 'n' : ''}">${COLS[k] || k}</th>`).join('')}</tr>
        ${rows.map(r => `<tr style="${r.bold ? 'font-weight:700;background:var(--soft)' : ''}">${keys.map(k => `<td class="${typeof r[k] === 'number' ? 'n' : ''} ${typeof r[k] === 'number' && r[k] < 0 && k !== 'days_left' ? 'neg' : ''}">${fmt(k, r[k])}</td>`).join('')}</tr>`).join('') || `<tr><td class="empty" colspan="${keys.length || 1}">لا بيانات في هذه المدة</td></tr>`}
        ${cur !== 'income' && rows.length > 1 && sums.some(s => s !== null) ? `<tr style="font-weight:700">${sums.map((s, i) => `<td class="n">${i === 0 ? 'المجموع' : s === null ? '' : R.n(Math.round(s))}</td>`).join('')}</tr>` : ''}</table></div>`}`;
    $('#rf').onsubmit = e => { e.preventDefault(); const fd = new FormData(e.target); const r = fd.get('r'); fd.delete('r'); location.hash = `#/reports/${r}?` + new URLSearchParams([...fd].filter(x => x[1])); };
    $('#rf').r.onchange = e => { location.hash = '#/reports/' + e.target.value; };
    $('#pickP') && ($('#pickP').onclick = async () => { const pr = await R.pickProduct(); if (!pr) return; location.hash = `#/reports/item?product=${pr.id}&d1=${d1}&d2=${d2}`; });
    $('#csvB').onclick = () => {
      const q = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
      const csv = '﻿' + [keys.map(k => q(COLS[k] || k)).join(','), ...rows.map(r => keys.map(k => q(r[k])).join(','))].join('\r\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = `RAZ-${cur}-${d1}_${d2}.csv`; a.click();
    };
  };

  /* ================= labels ================= */
  R.views.labels = async (v, _a, alive) => {
    const p = new URLSearchParams(location.hash.split('?')[1] || '');
    R.labelQueue = R.labelQueue || [];
    if (p.get('p') && !R.labelQueue.some(x => x.product_id === p.get('p') && !x.batch_id)) {
      const pr = await R.q(sb.from('products').select('id,trade_name,strength,product_units(price,is_default,factor)').eq('id', p.get('p')).single());
      R.labelQueue.push({ product_id: pr.id, name: R.pname(pr), price: (pr.product_units.find(u => u.is_default) || pr.product_units[0])?.price, copies: 1 });
    }
    if (!alive()) return;
    const st = R.st || {};
    v.innerHTML = `<div class="top"><h1>طباعة الملصقات</h1><div class="actions"><button class="btn" id="addL">+ صنف</button><button class="btn p" id="prL" ${R.labelQueue.length ? '' : 'disabled'}>طباعة</button></div></div>
      <p class="note">مقاس الملصق ${st.label_width_mm}×${st.label_height_mm} مم (يُغيّر من الإعدادات). الصنف بلا باركود يُعطى رمزاً داخلياً تلقائياً. ملصق الوجبة يحمل رمزها ويختار الوجبة نفسها عند البيع.</p>
      <div class="tbl"><table><tr><th>الصنف</th><th>النوع</th><th class="n">السعر</th><th class="n">النسخ</th><th></th></tr>
      ${R.labelQueue.map((x, i) => `<tr><td>${esc(x.name)}</td><td>${x.batch_id ? 'وجبة ' + esc(x.batch_no) : 'صنف'}</td><td class="n">${R.n(x.price)}</td><td class="n"><input type="number" min="1" max="500" value="${x.copies}" data-cp="${i}" style="width:80px"></td><td><button class="btn d" data-rm="${i}">×</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">أضف أصنافاً للطباعة</td></tr>'}</table></div>
      <div class="labels" id="lprev"></div>`;
    $('#addL').onclick = async () => {
      const pr = await R.pickProduct(); if (!pr) return;
      const bs = await R.q(sb.from('v_batch_stock').select('batch_id,batch_no,expiry,qty').eq('product_id', pr.id).gt('qty', 0).order('expiry'));
      const a = await R.ask(R.pname(pr), `<label class="full">نوع الملصق<select name="b"><option value="">باركود الصنف (للرف والعلبة)</option>${bs.map(b => `<option value="${b.batch_id}">وجبة ${esc(b.batch_no)} — ينتهي ${R.d(b.expiry)} (${b.qty})</option>`).join('')}</select></label><label>عدد النسخ<input name="c" type="number" min="1" value="1"></label>`, 'إضافة');
      if (!a) return;
      const b = bs.find(x => x.batch_id === a.b);
      R.labelQueue.push({ product_id: pr.id, name: R.pname(pr), price: (pr.product_units.find(u => u.is_default) || pr.product_units[0])?.price, copies: +a.c || 1, batch_id: b?.batch_id, batch_no: b?.batch_no, expiry: b?.expiry });
      R.render();
    };
    v.onchange = e => { const i = e.target.dataset.cp; if (i !== undefined) R.labelQueue[+i].copies = Math.max(1, +e.target.value || 1); };
    v.onclick = e => { const i = e.target.dataset.rm; if (i !== undefined) { R.labelQueue.splice(+i, 1); R.render(); } };
    $('#prL').onclick = e => R.busy(e.currentTarget, async () => {
      const W = st.label_width_mm || 38, H = st.label_height_mm || 25;
      let html = '';
      for (const x of R.labelQueue) {
        const code = x.batch_id ? await R.rpc('ensure_batch_label', { b: x.batch_id }) : R.showCode(await R.rpc('ensure_product_barcode', { p: x.product_id }));
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        JsBarcode(svg, code, { format: /^\d{13}$/.test(code) && R.validGtin(code) ? 'EAN13' : 'CODE128', displayValue: false, margin: 0, height: 40, width: 1.4 });
        svg.setAttribute('preserveAspectRatio', 'none');
        const one = `<div class="lab" style="width:${W}mm;height:${H}mm"><div class="n">${esc(x.name)}</div>${svg.outerHTML}<div class="c">${esc(code)}</div>
          <div class="m"><b>${x.price ? R.n(x.price) + ' د.ع' : ''}</b><span>${x.expiry ? 'EXP ' + x.expiry.slice(0, 7) : ''}</span></div></div>`;
        html += one.repeat(x.copies);
      }
      $('#lprev').innerHTML = html;
      R.print(`<style>@page{size:${W}mm ${H}mm;margin:0}.lab{page-break-after:always}</style><div>${html}</div>`);
    });
  };

  /* ================= settings ================= */
  R.views.settings = async (v, _a, alive) => {
    const [st, et, it, pa] = await Promise.all([R.loadSettings(), R.q(sb.from('expense_types').select('*').order('name')), R.q(sb.from('income_types').select('*').order('name')), R.q(sb.from('partners').select('*').order('name'))]);
    if (!alive()) return;
    const N = (k, l, extra = '') => `<label>${l}<input name="${k}" type="number" step="any" value="${st[k] ?? ''}" ${extra}></label>`;
    const list = (rows, tbl) => rows.map(r => `<span class="tag t-yel">${esc(r.name)}${r.share_pct !== undefined ? ' ' + r.share_pct + '%' : ''} <a href="#" data-dt="${tbl}" data-id="${r.id}" style="color:inherit">×</a></span>`).join(' ');
    v.innerHTML = `<div class="top"><h1>الإعدادات</h1></div>
      <form class="card form" id="stF"><h2 class="full">بيانات الصيدلية والفاتورة</h2>
        <label>اسم الصيدلية<input name="name" value="${esc(st.name)}" required></label><label>العنوان<input name="address" value="${esc(st.address)}"></label><label>الهاتف<input name="phone" value="${esc(st.phone)}" dir="ltr"></label>
        <label class="full">تذييل الإيصال<input name="receipt_footer" value="${esc(st.receipt_footer)}"></label>
        ${N('receipt_width_mm', 'عرض الإيصال (مم)')}${N('label_width_mm', 'عرض الملصق (مم)')}${N('label_height_mm', 'ارتفاع الملصق (مم)')}
        <h2 class="full">الأسعار والخصم</h2>${N('margin_pct', 'هامش الربح المقترح %')}${N('rounding_step', 'تقريب الفاتورة إلى (د.ع)')}${N('usd_rate', 'سعر الدولار')}
        ${N('max_disc_cashier', 'أقصى خصم للكاشير %')}${N('max_disc_pharmacist', 'أقصى خصم للصيدلاني %')}
        <h2 class="full">التنبيهات</h2><label>أيام تنبيه الصلاحية (مفصولة بفاصلة)<input name="alert_days" value="${(st.alert_days || []).join(',')}" dir="ltr"></label>
        ${N('stagnant_days', 'الصنف راكد بعد (يوم)')}${N('short_expiry_days', 'صلاحية قصيرة عند الاستلام أقل من (يوم)')}
        <div class="actions full"><button class="btn p">حفظ الإعدادات</button></div></form>
      <div class="grid3"><div class="card"><h2>أنواع المصاريف</h2><div>${list(et, 'expense_types')}</div><button class="btn" data-add="expense_types">+ نوع</button></div>
        <div class="card"><h2>أنواع الإيرادات الأخرى</h2><div>${list(it, 'income_types')}</div><button class="btn" data-add="income_types">+ نوع</button></div>
        <div class="card"><h2>الشركاء وحصص الأرباح</h2><div>${list(pa, 'partners')}</div><button class="btn" data-add="partners">+ شريك</button></div></div>
      <div class="card"><h2>معلومات النسخة السحابية</h2><p class="note">البيانات محفوظة في Supabase وتُنسخ احتياطياً يومياً على خوادمهم. هذه النسخة منفصلة عن البرنامج المنصّب على الحاسوب ولا تتزامن معه.</p>
        <div class="actions"><button class="btn" id="expAll">تنزيل نسخة من البيانات (JSON)</button></div></div>`;
    $('#stF').onsubmit = e => {
      e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
      const row = { ...f, alert_days: f.alert_days.split(/[,،\s]+/).map(Number).filter(x => x > 0) };
      ['receipt_width_mm', 'label_width_mm', 'label_height_mm', 'margin_pct', 'rounding_step', 'usd_rate', 'max_disc_cashier', 'max_disc_pharmacist', 'stagnant_days', 'short_expiry_days'].forEach(k => { row[k] = +row[k] || 0; });
      R.busy(e.submitter, async () => { await R.q(sb.from('settings').update(row).eq('id', 1)); await R.loadSettings(); R.toast('حُفظت الإعدادات'); });
    };
    v.onclick = async e => {
      const t = e.target;
      if (t.dataset.dt) { e.preventDefault(); if (await R.confirm('حذف؟', 'حذف', true)) R.busy(null, async () => { await R.q(sb.from(t.dataset.dt).delete().eq('id', t.dataset.id)); R.forget(t.dataset.dt); R.render(); }); }
      if (t.dataset.add) {
        const pt = t.dataset.add === 'partners';
        const a = await R.ask('إضافة', `<label>الاسم<input name="name" required></label>${pt ? '<label>الحصة %<input name="share_pct" type="number" step="any" min="0" max="100" required></label>' : ''}`);
        if (a) R.busy(null, async () => { await R.q(sb.from(t.dataset.add).insert(pt ? { name: a.name, share_pct: +a.share_pct } : { name: a.name })); R.forget(t.dataset.add); R.render(); });
      }
    };
    $('#expAll').onclick = e => R.busy(e.currentTarget, async () => {
      const out = {};
      for (const t of ['settings', 'warehouses', 'locations', 'products', 'product_units', 'product_barcodes', 'suppliers', 'customers', 'batches', 'purchases', 'purchase_items', 'sales', 'sale_items', 'returns', 'return_items', 'payments', 'expenses', 'incomes', 'treasuries', 'shifts']) {
        let all = [], from = 0;
        for (;;) { const part = await R.q(sb.from(t).select('*').range(from, from + 999)); all = all.concat(part); if (part.length < 1000) break; from += 1000; }
        out[t] = all;
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' })); a.download = `RAZ-backup-${R.today()}.json`; a.click();
    });
  };

  /* ================= users ================= */
  const CAPS = { sell: 'البيع', sell_credit: 'البيع بالآجل', edit_price: 'تعديل السعر عند البيع', view_cost: 'رؤية الكلفة والأرباح', returns: 'المرتجعات', cancel_sales: 'إلغاء الفواتير والدفعات', shift: 'الوردية', expenses: 'المصاريف',
    manage_products: 'إدارة الأصناف', manage_guide: 'إدارة الدليل', purchase: 'المشتريات', purchase_return: 'مرتجع الشراء', manage_suppliers: 'الموردون', pay_supplier: 'الدفع للموردين', manage_customers: 'الزبائن',
    receive_payment: 'قبض الديون', stock_ops: 'عمليات المخزن', write_off: 'الإتلاف والتبرع', stock_count: 'الجرد', labels: 'الملصقات', reports_stock: 'تقارير المخزون', reports_finance: 'التقارير المالية',
    treasury: 'الخزينة', settings: 'الإعدادات', users: 'المستخدمون', audit: 'سجل التدقيق' };
  const fnCall = async body => {
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(window.RAZ_CONFIG.url + '/functions/v1/admin-users', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: window.RAZ_CONFIG.key, Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify(body) }).then(x => x.json());
    if (r.error) throw new Error(r.error); return r;
  };
  R.views.users = async (v, _a, alive) => {
    const us = await R.q(sb.from('profiles').select('id,username,display_name,role,extra_caps,denied_caps,is_active,created_at').order('created_at'));
    if (!alive()) return;
    v.innerHTML = `<div class="top"><h1>المستخدمون</h1><div class="actions"><button class="btn p" id="newU">+ مستخدم</button></div></div>
      <div class="tbl"><table><tr><th>الاسم</th><th>اسم الدخول</th><th>الدور</th><th>صلاحيات إضافية / ممنوعة</th><th>الحالة</th><th></th></tr>
      ${us.map(u => `<tr><td><b>${esc(u.display_name)}</b></td><td class="ltr">${esc(u.username)}</td><td>${R.ROLE[u.role]}</td>
        <td class="small">${u.extra_caps.map(c => '+' + (CAPS[c] || c)).join('، ')} ${u.denied_caps.map(c => '−' + (CAPS[c] || c)).join('، ')}</td><td>${u.is_active ? '<span class="tag t-ok">فعّال</span>' : '<span class="tag t-crit">موقوف</span>'}</td>
        <td><div class="actions"><button class="btn" data-ed="${u.id}">تعديل</button><button class="btn" data-pw="${u.id}">كلمة المرور</button></div></td></tr>`).join('')}</table></div>
      <p class="note">الكاشير: بيع ووردية وقبض فقط. الصيدلاني: كل شيء عدا الإلغاء والمالية والإعدادات. أمين المخزن: الأصناف والمشتريات والمخزون. أضف أو امنع صلاحية لأي شخص من «تعديل».</p>`;
    $('#newU').onclick = async () => {
      const a = await R.ask('مستخدم جديد', `<label>الاسم الظاهر<input name="display_name" required></label><label>اسم الدخول (إنجليزي)<input name="username" required dir="ltr" pattern="[A-Za-z0-9._-]{3,30}"></label>
        <label>كلمة المرور (8+)<input name="password" type="text" minlength="8" required dir="ltr" autocomplete="off"></label><label>الدور<select name="role">${Object.entries(R.ROLE).map(([k, l]) => `<option value="${k}" ${k === 'cashier' ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`, 'إنشاء');
      if (a) R.busy(null, async () => { await fnCall({ action: 'create', ...a, username: a.username.toLowerCase() }); R.toast(`أُنشئ الحساب ${a.username.toLowerCase()}`); R.render(); });
    };
    v.onclick = async e => {
      const t = e.target;
      if (t.dataset.pw) {
        const a = await R.ask('كلمة مرور جديدة', '<label class="full">كلمة المرور (8 أحرف على الأقل)<input name="p" minlength="8" required dir="ltr" autocomplete="off"></label>', 'تغيير');
        if (a) R.busy(null, async () => { await fnCall({ action: 'set_password', user_id: t.dataset.pw, password: a.p }); R.toast('تغيّرت كلمة المرور'); });
      }
      if (t.dataset.ed) {
        const u = us.find(x => x.id === t.dataset.ed);
        const capRow = c => `<label class="chk" style="font-size:13px"><select name="c_${c}" style="padding:2px 4px;font-size:13px"><option value="">حسب الدور</option><option value="+" ${u.extra_caps.includes(c) ? 'selected' : ''}>منح</option><option value="-" ${u.denied_caps.includes(c) ? 'selected' : ''}>منع</option></select> ${CAPS[c]}</label>`;
        const a = await R.ask('تعديل ' + u.username, `<label>الاسم الظاهر<input name="display_name" value="${esc(u.display_name)}" required></label>
          <label>الدور<select name="role">${Object.entries(R.ROLE).map(([k, l]) => `<option value="${k}" ${k === u.role ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="chk"><input type="checkbox" name="active" ${u.is_active ? 'checked' : ''}> فعّال</label>
          <details class="full"><summary>استثناءات الصلاحيات</summary><div class="form" style="margin-top:8px">${Object.keys(CAPS).map(capRow).join('')}</div></details>`);
        if (!a) return;
        const extra = Object.keys(CAPS).filter(c => a['c_' + c] === '+'), denied = Object.keys(CAPS).filter(c => a['c_' + c] === '-');
        R.busy(null, async () => { await R.rpc('admin_set_user', { uid: u.id, p_display: a.display_name, p_role: a.role, p_extra: extra, p_denied: denied, p_active: a.active }); R.toast('حُفظ'); R.render(); });
      }
    };
  };

  /* ================= my account ================= */
  R.views.account = async v => {
    v.innerHTML = `<div class="top"><h1>حسابي</h1></div>
      <div class="card"><dl class="kv"><dt>الاسم</dt><dd>${esc(R.me.display_name)}</dd><dt>اسم الدخول</dt><dd class="ltr" style="text-align:start">${esc(R.me.username)}</dd><dt>الدور</dt><dd>${R.ROLE[R.me.role]}</dd></dl></div>
      <div class="grid3"><form class="card" id="pwF"><h2>تغيير كلمة المرور</h2><label>كلمة المرور الجديدة<input name="p" type="password" minlength="8" required dir="ltr" autocomplete="new-password"></label><button class="btn p">تغيير</button></form>
        ${R.can('cancel_sales') ? `<form class="card" id="pinF"><h2>رمز الموافقة عند الكاشير</h2><p class="note">يُطلب عند خصم أعلى من حد الكاشير أو تجاوز سقف دين الزبون. ${R.me.has_pin ? 'لديك رمز حالياً.' : '<b>لم تضع رمزاً بعد.</b>'}</p>
          <label>رمز من 4 إلى 6 أرقام<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,6}" required dir="ltr" autocomplete="off"></label><button class="btn p">حفظ الرمز</button></form>` : ''}</div>`;
    $('#pwF').onsubmit = e => { e.preventDefault(); R.busy(e.submitter, async () => { const { error } = await sb.auth.updateUser({ password: e.target.p.value }); if (error) throw error; e.target.reset(); R.toast('تغيّرت كلمة المرور'); }); };
    $('#pinF') && ($('#pinF').onsubmit = e => { e.preventDefault(); R.busy(e.submitter, async () => { await R.rpc('set_my_pin', { pin: e.target.pin.value }); R.me.has_pin = true; e.target.reset(); R.toast('حُفظ رمز الموافقة'); }); });
  };
})();
