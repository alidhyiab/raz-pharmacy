/* RAZ web — purchases and stock documents (transfers, vouchers, counts) */
(() => {
  const R = window.RAZ, { sb, esc, $, $$ } = R;
  const like = q => `%${q.trim().replace(/[%_,()]/g, ' ')}%`;
  const STATUS = { draft: '<span class="tag t-yel">مسودة</span>', posted: '<span class="tag t-ok">معتمدة</span>', cancelled: '<span class="tag t-crit">ملغاة</span>' };

  /* product picker shared by all documents: by name or by any barcode */
  R.pickProduct = () => new Promise(res => {
    const sh = R.modal(`<div class="tot"><h2>اختر الصنف</h2><button class="btn" data-close-btn>إغلاق</button></div>
      <form class="actions" id="ppF"><input class="scan" id="ppIn" placeholder="اسم الصنف أو امسح الباركود" autofocus style="flex:1" autocomplete="off"><button class="btn" type="button" data-cam="#ppIn">${R.icon('camera','s')}</button></form>
      <div class="results" id="ppRes"></div>`);
    const inp = sh.querySelector('#ppIn'), box = sh.querySelector('#ppRes'); let t; let list = [];
    const sel = 'id,trade_name,strength,base_unit,product_units(id,name,factor,price,is_default)';
    const done = p => { R.modal(''); p.product_units.sort((a, b) => a.factor - b.factor); res(p); };
    inp.oninput = () => { clearTimeout(t); t = setTimeout(async () => {
      if (inp.value.trim().length < 2) return;
      list = await R.q(sb.from('products').select(sel).eq('is_active', true).or(`trade_name.ilike.${like(inp.value)},generic_name.ilike.${like(inp.value)}`).order('trade_name').limit(15)).catch(R.err) || [];
      box.innerHTML = list.map(p => `<button class="res" data-id="${p.id}"><b>${esc(R.pname(p))}</b><span class="small">${esc(p.base_unit)}</span></button>`).join('') || '<div class="small">لا نتائج</div>';
    }, 250); };
    sh.querySelector('#ppF').onsubmit = async e => {
      e.preventDefault();
      const f = await R.findByCode(inp.value).catch(() => ({}));
      if (f.product_id) { const p = await R.q(sb.from('products').select(sel).eq('id', f.product_id).single()); p._scan = f; return done(p); }
      if (/^\d{8,14}$/.test(f.key || '') || (f.kind && f.kind !== 'other')) {
        const r = await R.resolveCode(inp.value);
        if (r?.product_id) { const p = await R.q(sb.from('products').select(sel).eq('id', r.product_id).single()); p._scan = { ...f, ...r }; return done(p); }
        return res(null);
      }
      if (list.length === 1) return done(list[0]);
    };
    box.onclick = e => { const b = e.target.closest('[data-id]'); if (b) done(list.find(p => p.id === b.dataset.id)); };
  });

  /* ================= purchases ================= */
  R.views.purchases = async (v, [id], alive) => {
    if (id) return purchaseDoc(v, id, alive);
    const rows = await R.q(sb.from('purchases').select('id,number,invoice_date,supplier_invoice_no,total,consignment_value,status,payment_type,currency,suppliers(name)').order('created_at', { ascending: false }).limit(200));
    if (!alive()) return;
    v.innerHTML = `<div class="top"><h1>المشتريات</h1><div class="actions"><button class="btn" id="photoP">${R.icon('camera', 's')}قراءة فاتورة من صورة</button><button class="btn p" id="newP">${R.icon('plus', 's')}فاتورة شراء</button></div></div>
      <div class="tbl"><table><tr><th>الرقم</th><th>التاريخ</th><th>المورد</th><th class="hide-s">رقم فاتورته</th><th>الدفع</th><th class="n">المبلغ</th><th>الحالة</th></tr>
      ${rows.map(r => `<tr class="click" data-href="#/purchases/${r.id}"><td class="ltr">${esc(r.number || '—')}</td><td>${R.d(r.invoice_date)}</td><td>${esc(r.suppliers?.name)}</td><td class="hide-s ltr">${esc(r.supplier_invoice_no)}</td>
        <td>${r.payment_type === 'cash' ? 'نقدي' : 'آجل'}</td><td class="n">${r.status === 'posted' ? R.money(r.total) : '—'}</td><td>${STATUS[r.status]}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">لا فواتير شراء</td></tr>'}</table></div>`;
    v.onclick = e => { const tr = e.target.closest('[data-href]'); if (tr) location.hash = tr.dataset.href; };
    $('#photoP').onclick = () => R.readInvoicePhoto(null);
    $('#newP').onclick = async () => {
      const sups = await R.q(sb.from('suppliers').select('id,name').eq('is_active', true).order('name'));
      if (!sups.length) { R.toast('أضف مورداً أولاً من صفحة الموردين', 'warn'); return R.go('suppliers'); }
      const a = await R.ask('فاتورة شراء جديدة', `<label>المورد<select name="supplier_id" required>${R.opts(sups)}</select></label><label>رقم فاتورة المورد<input name="no" dir="ltr"></label>
        <label>التاريخ<input name="d" type="date" value="${R.today()}"></label><label>الدفع<select name="pt"><option value="credit">آجل</option><option value="cash">نقدي</option></select></label>
        <label>العملة<select name="cur"><option>IQD</option><option>USD</option></select></label><label>سعر الدولار<input name="rate" type="number" step="any" value="${R.st?.usd_rate || ''}"></label>`, 'إنشاء');
      if (!a) return;
      R.busy(null, async () => {
        const [p] = await R.q(sb.from('purchases').insert({ supplier_id: a.supplier_id, supplier_invoice_no: a.no, invoice_date: a.d, payment_type: a.pt, currency: a.cur, usd_rate: a.cur === 'USD' ? +a.rate : null }).select());
        R.go('purchases/' + p.id);
      });
    };
  };

  const purchaseDoc = async (v, id, alive) => {
    const [p, items, whs] = await Promise.all([
      R.q(sb.from('purchases').select('*,suppliers(name)').eq('id', id).single()),
      R.q(sb.from('purchase_items').select('*,products(trade_name,strength,base_unit,product_units(id,name,factor,price))').eq('purchase_id', id).order('created_at')),
      R.list('warehouses'),
    ]);
    if (!alive()) return;
    const draft = p.status === 'draft';
    const rate = p.currency === 'USD' ? (+p.usd_rate || +R.st?.usd_rate || 1) : 1;
    const step = +R.st?.rounding_step || 0;
    const costOf = i => (+i.unit_price || 0) * rate * (+i.qty || 0) / Math.max(1, (+i.qty || 0) + (+i.bonus || 0));
    const marginOf = i => { const c = costOf(i); return c > 0 && +i.new_price > 0 ? Math.round((i.new_price / c - 1) * 1000) / 10 : ''; };
    const priceFor = (i, m) => R.roundStep(costOf(i) * (1 + m / 100), step);
    const rows = items.map(i => {
      const us = i.products.product_units.sort((a, b) => a.factor - b.factor);
      return draft ? `<div class="pl" data-it="${i.id}"><label>الصنف<b>${esc(R.pname(i.products))}</b></label>
        <label>الوحدة<select data-f="unit_id">${us.map(u => `<option value="${u.id}" ${u.id === i.unit_id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
        <label>الكمية<input data-f="qty" type="number" min="0" value="${i.qty}"></label><label>بونص<input data-f="bonus" type="number" min="0" value="${i.bonus}"></label>
        <label>سعر الشراء<input data-f="unit_price" type="number" min="0" step="any" value="${i.unit_price}"></label>
        <label>الوجبة<input data-f="batch_no" value="${esc(i.batch_no)}" dir="ltr" required></label>
        <label>الانتهاء<input data-f="expiry" type="date" value="${i.expiry}"></label>
        <button class="btn d" data-del="${i.id}" title="حذف" style="align-self:end">×</button>
        <label>الربح %<input data-m="${i.id}" type="number" step="any" value="${marginOf(i)}" placeholder="${R.st?.margin_pct ?? 25}"></label>
        <label>سعر البيع (د.ع) لل${esc(us.find(u => u.id === i.unit_id)?.name || 'وحدة')}<input data-f="new_price" type="number" min="0" step="any" value="${i.new_price ?? ''}" placeholder="الحالي ${R.n(us.find(u => u.id === i.unit_id)?.price)}"></label>
        <span class="small" style="align-self:center">الكلفة الفعلية ${R.n(Math.round(costOf(i)))} د.ع${+i.bonus ? ' (بعد البونص)' : ''}</span>
        <label>المخزن<select data-f="warehouse_id">${R.opts(whs, i.warehouse_id, w => w.name, 'مخزن البيع')}</select></label>
        <label class="chk"><input type="checkbox" data-f="is_consignment" ${i.is_consignment ? 'checked' : ''}> أمانة</label></div>`
        : `<tr><td>${esc(R.pname(i.products))}</td><td class="n">${i.qty}${i.bonus ? ' + ' + i.bonus : ''} ${esc(us.find(u => u.id === i.unit_id)?.name)}</td><td class="n">${R.n(i.unit_price)}</td><td class="ltr">${esc(i.batch_no)}</td><td>${R.d(i.expiry)}</td><td class="n">${R.n(i.qty * i.unit_price)}</td>
          ${R.can('purchase_return') ? `<td><input type="number" min="0" data-ret="${i.id}" value="0" style="width:80px" title="كمية الإرجاع بالوحدة الصغرى"></td>` : ''}</tr>`;
    });
    const gross = items.reduce((t, i) => t + i.qty * i.unit_price, 0);
    v.innerHTML = `<div class="top"><div><h1>فاتورة شراء ${esc(p.number || '(مسودة)')}</h1><div class="sub">${esc(p.suppliers?.name)} · ${R.d(p.invoice_date)} · ${p.payment_type === 'cash' ? 'نقدي' : 'آجل'} · ${p.currency}${p.supplier_invoice_no ? ' · رقم المورد ' + esc(p.supplier_invoice_no) : ''}</div></div>
      <div class="actions">${STATUS[p.status]}${draft ? '<button class="btn d" id="delP">حذف المسودة</button>' : ''}<a class="btn" href="#/purchases">رجوع</a></div></div>
      ${draft ? `<div class="card"><div class="tot"><h2>الأصناف</h2><div class="actions"><button class="btn" id="photoI">${R.icon('camera', 's')}قراءة فاتورة من صورة</button><button class="btn p" id="addI">${R.icon('plus', 's')}صنف (بحث أو باركود)</button></div></div>
        ${items.length ? `<div class="actions mutebox" style="background:var(--soft);border-radius:12px;padding:10px 12px"><span class="actions">${R.icon('percent', 's')}<b>نسبة الربح لكل الأصناف</b></span>
          <input id="mAll" type="number" step="any" value="${R.st?.margin_pct ?? 25}" style="width:90px"><span>%</span>
          <button class="btn" id="mApply">تطبيق على الكل</button>
          <label class="chk"><input type="checkbox" id="mProp" checked> عدّل أسعار الوحدات الأخرى بالتناسب عند الاعتماد</label></div>` : ''}<div id="plBox">${rows.join('') || '<div class="empty">أضف الأصناف. مسح الرمز المربع يملأ الوجبة والانتهاء تلقائياً.</div>'}</div>
        <div class="form"><label>خصم على الفاتورة (${p.currency})<input id="pDisc" type="number" min="0" step="any" value="${p.discount}"></label><label>ملاحظات<input id="pNotes" value="${esc(p.notes)}"></label></div>
        <div class="tot"><span>المجموع قبل الخصم</span><b>${R.n(gross)} ${p.currency}</b></div>
        <div class="actions"><button class="btn p" id="postP" ${items.length ? '' : 'disabled'}>اعتماد الفاتورة وإدخال المخزون</button><span class="note">بعد الاعتماد لا تُعدّل؛ تُصحح بمرتجع.</span></div></div>`
      : `<div class="tbl"><table><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">السعر</th><th>الوجبة</th><th>الانتهاء</th><th class="n">القيمة</th>${R.can('purchase_return') ? '<th>إرجاع</th>' : ''}</tr>${rows.join('')}</table></div>
        <div class="card"><dl class="kv"><dt>المجموع</dt><dd>${R.money(p.subtotal)}</dd><dt>الخصم</dt><dd>${R.n(p.discount)} ${p.currency}</dd><dt>الصافي (بالدينار)</dt><dd><b>${R.money(p.total)}</b></dd>${+p.consignment_value ? `<dt>بضاعة أمانة</dt><dd>${R.money(p.consignment_value)}</dd>` : ''}</dl>
        ${R.can('purchase_return') && p.status === 'posted' ? '<div class="actions"><input id="retReason" placeholder="سبب الإرجاع"><button class="btn" id="retP">إرجاع الكميات المحددة للمورد</button></div>' : ''}</div>`}`;

    if (!draft) {
      $('#retP') && ($('#retP').onclick = e => {
        const its = $$('[data-ret]').map(x => ({ item_id: x.dataset.ret, qty: +x.value })).filter(x => x.qty > 0);
        if (!its.length) return R.toast('حدد كمية الإرجاع', 'warn');
        R.busy(e.currentTarget, async () => { const r = await R.rpc('purchase_return', { pid: id, items: its, reason: $('#retReason').value }); R.toast(`سُجل مرتجع الشراء ${r.number}`); R.render(); });
      });
      return;
    }
    const save = async (row, f, val) => R.q(sb.from('purchase_items').update({ [f]: val }).eq('id', row)).catch(R.err);
    $('#plBox').onchange = e => {
      const el = e.target;
      if (el.dataset.m) {
        const it = items.find(x => x.id === el.dataset.m); if (el.value === '') return;
        it.new_price = priceFor(it, +el.value);
        const np = el.closest('[data-it]').querySelector('[data-f=new_price]'); np.value = it.new_price;
        return save(it.id, 'new_price', it.new_price);
      }
      if (el.dataset.f === 'new_price' || ['unit_price', 'qty', 'bonus'].includes(el.dataset.f)) {
        const it = items.find(x => x.id === el.closest('[data-it]').dataset.it); it[el.dataset.f] = el.value === '' ? null : +el.value;
        const mi = el.closest('[data-it]').querySelector('[data-m]'); if (mi) mi.value = marginOf(it);
      }
      const f = el.dataset.f; if (!f) return;
      const val = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? null : +el.value) : (el.value || (f === 'warehouse_id' ? null : ''));
      save(el.closest('[data-it]').dataset.it, f, val);
    };
    $('#plBox').onclick = async e => { const d = e.target.dataset.del; if (d) { await R.q(sb.from('purchase_items').delete().eq('id', d)).catch(R.err); R.render(); } };
    $('#pDisc').onchange = e => R.q(sb.from('purchases').update({ discount: +e.target.value || 0 }).eq('id', id)).catch(R.err);
    $('#pNotes').onchange = e => R.q(sb.from('purchases').update({ notes: e.target.value }).eq('id', id)).catch(R.err);
    $('#addI').onclick = async () => {
      const pr = await R.pickProduct(); if (!pr) return;
      const big = pr.product_units[pr.product_units.length - 1];
      R.busy(null, async () => {
        await R.q(sb.from('purchase_items').insert({ purchase_id: id, product_id: pr.id, unit_id: (pr._scan?.unit_id) || big.id, qty: 1,
          batch_no: pr._scan?.batch || '', expiry: pr._scan?.expiry || R.addDays(R.today(), 730) }));
        R.render();
      });
    };
    $('#mApply') && ($('#mApply').onclick = e => R.busy(e.currentTarget, async () => {
      const m = +$('#mAll').value;
      for (const it of items) { it.new_price = priceFor(it, m); await R.q(sb.from('purchase_items').update({ new_price: it.new_price }).eq('id', it.id)); }
      R.toast(`طُبّقت نسبة ربح ${m}% على ${items.length} صنف`); R.render();
    }));
    $('#photoI').onclick = () => R.readInvoicePhoto ? R.readInvoicePhoto(p) : R.toast('غير متوفر', 'warn');
    $('#delP').onclick = async () => { if (await R.confirm('حذف المسودة؟', 'حذف', true)) R.busy(null, async () => { await R.q(sb.from('purchases').delete().eq('id', id)); R.go('purchases'); }); };
    $('#postP').onclick = e => R.busy(e.currentTarget, async () => {
      await new Promise(r => setTimeout(r, 300));
      const prop = $('#mProp')?.checked;
      const r = await R.rpc('post_purchase', { pid: id });
      if (prop) for (const it of items.filter(x => +x.new_price > 0)) {
        const us = it.products.product_units, base = us.find(u => u.id === it.unit_id);
        for (const u of us) if (u.id !== it.unit_id && base) await sb.from('product_units').update({ price: R.roundStep(it.new_price * u.factor / base.factor, step) }).eq('id', u.id);
      }
      R.toast(`اعتُمدت ${r.number}: ${R.money(r.total)}`); R.render(); R.updatePill();
    });
  };

  /* ================= stock ================= */
  const VK = { opening: 'رصيد افتتاحي', sample_in: 'عينات واردة', adjust_in: 'تسوية بالزيادة', damage: 'إتلاف', donation: 'تبرع', gift: 'هدية', adjust_out: 'تسوية بالنقص' };
  const tabs = cur => `<div class="tabs">${[['', 'المخازن والمواقع'], ['vouchers', 'الأذونات'], ['transfers', 'التحويلات'], ['counts', 'الجرد']].map(([k, l]) => `<a href="#/stock${k ? '/' + k : ''}" class="${cur === k ? 'on' : ''}">${l}</a>`).join('')}</div>`;

  R.views.stock = async (v, [sec, id], alive) => {
    if (sec === 'vouchers') return id ? voucherDoc(v, id, alive) : listDocs(v, 'vouchers', alive);
    if (sec === 'transfers') return id ? transferDoc(v, id, alive) : listDocs(v, 'transfers', alive);
    if (sec === 'counts') return id ? countDoc(v, id, alive) : listDocs(v, 'counts', alive);
    R.forget('warehouses');
    const [whs, locs] = await Promise.all([R.list('warehouses'), R.q(sb.from('locations').select('*').order('name'))]);
    const val = R.can('view_cost') ? await R.q(sb.from('v_batch_stock').select('warehouse_id,qty,unit_cost').gt('qty', 0)) : [];
    if (!alive()) return;
    v.innerHTML = `<div class="top"><h1>المخزون</h1><div class="actions"><button class="btn" id="addW">+ مخزن</button></div></div>${tabs('')}
      <div class="grid3">${whs.map(w => { const vv = val.filter(x => x.warehouse_id === w.id); return `<div class="card"><div class="tot"><h2>${esc(w.name)}</h2>${w.is_sales_point ? '<span class="tag t-ok">نقطة البيع</span>' : ''}</div>
        ${R.can('view_cost') ? `<div class="small">قيمة المخزون بالكلفة: <b>${R.money(vv.reduce((t, x) => t + x.qty * x.unit_cost, 0))}</b></div>` : ''}
        <div class="small">المواقع: ${locs.filter(l => l.warehouse_id === w.id).map(l => `<span class="tag t-yel">${esc(l.name)}</span>`).join(' ') || '—'}</div>
        <div class="actions"><button class="btn" data-loc="${w.id}">+ موقع / رف</button>${!w.is_sales_point ? `<button class="btn" data-sp="${w.id}">اجعله نقطة البيع</button>` : ''}</div></div>`; }).join('')}</div>`;
    $('#addW').onclick = async () => { const a = await R.ask('مخزن جديد', '<label>الاسم<input name="name" required></label>'); if (a) R.busy(null, async () => { await R.q(sb.from('warehouses').insert({ name: a.name })); R.render(); }); };
    v.onclick = async e => {
      const t = e.target;
      if (t.dataset.loc) { const a = await R.ask('موقع جديد', '<label>اسم الرف أو الموقع<input name="name" required></label>'); if (a) R.busy(null, async () => { await R.q(sb.from('locations').insert({ warehouse_id: t.dataset.loc, name: a.name })); R.render(); }); }
      if (t.dataset.sp && await R.confirm('جعل هذا المخزن هو نقطة البيع؟')) R.busy(null, async () => {
        await R.q(sb.from('warehouses').update({ is_sales_point: false }).neq('id', t.dataset.sp));
        await R.q(sb.from('warehouses').update({ is_sales_point: true }).eq('id', t.dataset.sp));
        await R.q(sb.from('settings').update({ sales_warehouse_id: t.dataset.sp }).eq('id', 1)).catch(() => {});
        R.forget('warehouses'); R.render();
      });
    };
  };

  const listDocs = async (v, kind, alive) => {
    const whs = await R.list('warehouses'); const wn = w => whs.find(x => x.id === w)?.name || '';
    const rows = await R.q(sb.from(kind).select('*').order('created_at', { ascending: false }).limit(150));
    if (!alive()) return;
    const title = { vouchers: 'أذونات الإدخال والإخراج', transfers: 'التحويلات بين المخازن', counts: 'الجرد' }[kind];
    const desc = r => kind === 'vouchers' ? `${VK[r.kind]} · ${wn(r.warehouse_id)}${r.party ? ' · ' + esc(r.party) : ''}` : kind === 'transfers' ? `${wn(r.from_wh)} ← ${wn(r.to_wh)}` : `${wn(r.warehouse_id)} · ${esc(r.scope)}`;
    v.innerHTML = `<div class="top"><h1>${title}</h1><div class="actions"><button class="btn p" id="newD">+ جديد</button></div></div>${tabs(kind)}
      <div class="tbl"><table><tr><th>الرقم</th><th>التاريخ</th><th>التفاصيل</th><th>الحالة</th></tr>${rows.map(r => `<tr class="click" data-href="#/stock/${kind}/${r.id}"><td class="ltr">${esc(r.number || '—')}</td><td>${R.dt(r.created_at)}</td><td>${desc(r)}</td><td>${STATUS[r.status]}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">لا شيء بعد</td></tr>'}</table></div>`;
    v.onclick = e => { const tr = e.target.closest('[data-href]'); if (tr) location.hash = tr.dataset.href; };
    $('#newD').onclick = async () => {
      const W = R.opts(whs);
      if (kind === 'vouchers') {
        const a = await R.ask('إذن جديد', `<label>النوع<select name="kind">${Object.entries(VK).filter(([k]) => ['damage', 'donation', 'gift'].includes(k) ? R.can('write_off') : R.can('stock_ops')).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
          <label>المخزن<select name="wh">${W}</select></label><label>الجهة (اختياري)<input name="party"></label><label>السبب<input name="reason"></label>`, 'إنشاء');
        if (a) R.busy(null, async () => { const [d] = await R.q(sb.from('vouchers').insert({ kind: a.kind, warehouse_id: a.wh, party: a.party, reason: a.reason }).select()); R.go('stock/vouchers/' + d.id); });
      } else if (kind === 'transfers') {
        const a = await R.ask('تحويل جديد', `<label>من<select name="f">${W}</select></label><label>إلى<select name="t">${W}</select></label><label>ملاحظات<input name="notes"></label>`, 'إنشاء');
        if (a) R.busy(null, async () => { const [d] = await R.q(sb.from('transfers').insert({ from_wh: a.f, to_wh: a.t, notes: a.notes }).select()); R.go('stock/transfers/' + d.id); });
      } else {
        const locs = await R.q(sb.from('locations').select('id,name,warehouse_id').order('name'));
        const a = await R.ask('جرد جديد', `<label>المخزن<select name="wh">${W}</select></label><label>موقع محدد (اختياري)<select name="loc"><option value="">كل المخزن</option>${locs.map(l => `<option value="${l.id}">${esc(wn(l.warehouse_id))} / ${esc(l.name)}</option>`).join('')}</select></label>
          <label>طريقة البدء<select name="mode"><option value="fill">الكميات مملوءة بالرصيد الحالي (عدّل المختلف فقط)</option><option value="empty">فارغ — أعدّ كل شيء</option></select></label>`, 'بدء الجرد');
        if (a) R.busy(null, async () => { const c = await R.rpc('start_count', { wh: a.wh, loc: a.loc || null, mode: a.mode }); R.go('stock/counts/' + c); });
      }
    };
  };

  const batchPick = async (pr, wh) => {
    const bs = await R.q(sb.from('v_batch_stock').select('*').eq('product_id', pr.id).eq('warehouse_id', wh).gt('qty', 0).order('expiry'));
    if (!bs.length) { R.toast('لا رصيد لهذا الصنف في المخزن', 'warn'); return null; }
    const a = await R.ask(R.pname(pr), `<label class="full">الوجبة<select name="b">${bs.map(b => `<option value="${b.batch_id}" ${b.batch_id === pr._scan?.batch_id ? 'selected' : ''}>${esc(b.batch_no)} · ينتهي ${R.d(b.expiry)} · المتوفر ${b.qty} ${esc(pr.base_unit)}</option>`).join('')}</select></label>
      <label>الكمية<input name="q" type="number" min="1" value="1" required></label><label>الوحدة<select name="u">${pr.product_units.map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></label>`, 'إضافة');
    if (!a) return null;
    return { batch_id: a.b, qty: +a.q, unit: pr.product_units.find(u => u.id === a.u) };
  };

  const voucherDoc = async (v, id, alive) => {
    const [d, items] = await Promise.all([R.q(sb.from('vouchers').select('*,warehouses(name)').eq('id', id).single()),
      R.q(sb.from('voucher_items').select('*,products(trade_name,strength,base_unit),product_units(name),batches(batch_no,expiry)').eq('voucher_id', id))]);
    if (!alive()) return;
    const incoming = ['opening', 'sample_in', 'adjust_in'].includes(d.kind), draft = d.status === 'draft';
    v.innerHTML = `<div class="top"><div><h1>${VK[d.kind]} ${esc(d.number || '')}</h1><div class="sub">${esc(d.warehouses?.name)}${d.party ? ' · ' + esc(d.party) : ''}${d.reason ? ' · ' + esc(d.reason) : ''}</div></div>
      <div class="actions">${STATUS[d.status]}${draft ? '<button class="btn p" id="addI">+ صنف</button>' : ''}<a class="btn" href="#/stock/vouchers">رجوع</a></div></div>
      <div class="tbl"><table><tr><th>الصنف</th><th class="n">الكمية</th><th>الوجبة</th><th>الانتهاء</th>${incoming && R.can('view_cost') ? '<th class="n">الكلفة</th>' : ''}<th></th></tr>
      ${items.map(i => `<tr><td>${esc(R.pname(i.products))}</td><td class="n">${i.qty} ${esc(i.product_units?.name)}</td><td class="ltr">${esc(i.batches?.batch_no || i.batch_no)}</td><td>${R.d(i.batches?.expiry || i.expiry)}</td>${incoming && R.can('view_cost') ? `<td class="n">${R.n(i.unit_cost)}</td>` : ''}
        <td>${draft ? `<button class="btn d" data-del="${i.id}">×</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">لا أصناف</td></tr>'}</table></div>
      ${draft ? `<div class="actions"><button class="btn p" id="postD" ${items.length ? '' : 'disabled'}>اعتماد الإذن</button><button class="btn d" id="delD">حذف المسودة</button></div>` : ''}`;
    if (!draft) return;
    $('#addI').onclick = async () => {
      const pr = await R.pickProduct(); if (!pr) return;
      if (incoming) {
        const a = await R.ask(R.pname(pr), `<label>الكمية<input name="q" type="number" min="1" required value="1"></label><label>الوحدة<select name="u">${pr.product_units.map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></label>
          <label>رقم الوجبة<input name="b" required dir="ltr" value="${esc(pr._scan?.batch || '')}"></label><label>تاريخ الانتهاء<input name="e" type="date" required value="${pr._scan?.expiry || ''}"></label>
          <label>كلفة الوحدة المختارة (د.ع)<input name="c" type="number" min="0" step="any" value="0"></label>`, 'إضافة');
        if (a) R.busy(null, async () => { await R.q(sb.from('voucher_items').insert({ voucher_id: id, product_id: pr.id, unit_id: a.u, qty: +a.q, batch_no: a.b.trim(), expiry: a.e, unit_cost: +a.c || 0 })); R.render(); });
      } else {
        const b = await batchPick(pr, d.warehouse_id);
        if (b) R.busy(null, async () => { await R.q(sb.from('voucher_items').insert({ voucher_id: id, product_id: pr.id, unit_id: b.unit.id, qty: b.qty, batch_id: b.batch_id })); R.render(); });
      }
    };
    v.onclick = async e => { const x = e.target.dataset.del; if (x) R.busy(null, async () => { await R.q(sb.from('voucher_items').delete().eq('id', x)); R.render(); }); };
    $('#postD').onclick = e => R.busy(e.currentTarget, async () => { const r = await R.rpc('post_voucher', { vid: id }); R.toast('اعتُمد الإذن ' + r.number); R.render(); });
    $('#delD').onclick = async () => { if (await R.confirm('حذف المسودة؟', 'حذف', true)) R.busy(null, async () => { await R.q(sb.from('vouchers').delete().eq('id', id)); R.go('stock/vouchers'); }); };
  };

  const transferDoc = async (v, id, alive) => {
    const whs = await R.list('warehouses'); const wn = w => whs.find(x => x.id === w)?.name || '';
    const [d, items] = await Promise.all([R.q(sb.from('transfers').select('*').eq('id', id).single()),
      R.q(sb.from('transfer_items').select('*,batches(batch_no,expiry,products(trade_name,strength,base_unit))').eq('transfer_id', id))]);
    if (!alive()) return;
    const draft = d.status === 'draft';
    v.innerHTML = `<div class="top"><div><h1>تحويل ${esc(d.number || '')}</h1><div class="sub">من ${esc(wn(d.from_wh))} إلى ${esc(wn(d.to_wh))}</div></div>
      <div class="actions">${STATUS[d.status]}${draft ? '<button class="btn p" id="addI">+ صنف</button>' : ''}<a class="btn" href="#/stock/transfers">رجوع</a></div></div>
      <div class="tbl"><table><tr><th>الصنف</th><th>الوجبة</th><th>الانتهاء</th><th class="n">الكمية</th><th></th></tr>
      ${items.map(i => `<tr><td>${esc(R.pname(i.batches.products))}</td><td class="ltr">${esc(i.batches.batch_no)}</td><td>${R.d(i.batches.expiry)}</td><td class="n">${i.base_qty} ${esc(i.batches.products.base_unit)}</td><td>${draft ? `<button class="btn d" data-del="${i.id}">×</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">لا أصناف</td></tr>'}</table></div>
      ${draft ? `<div class="actions"><button class="btn p" id="postD" ${items.length ? '' : 'disabled'}>اعتماد التحويل</button><button class="btn d" id="delD">حذف المسودة</button></div>` : ''}`;
    if (!draft) return;
    $('#addI').onclick = async () => {
      const pr = await R.pickProduct(); if (!pr) return; const b = await batchPick(pr, d.from_wh);
      if (b) R.busy(null, async () => { await R.q(sb.from('transfer_items').insert({ transfer_id: id, batch_id: b.batch_id, base_qty: b.qty * b.unit.factor })); R.render(); });
    };
    v.onclick = async e => { const x = e.target.dataset.del; if (x) R.busy(null, async () => { await R.q(sb.from('transfer_items').delete().eq('id', x)); R.render(); }); };
    $('#postD').onclick = e => R.busy(e.currentTarget, async () => { const r = await R.rpc('post_transfer', { tid: id }); R.toast('اعتُمد التحويل ' + r.number); R.render(); });
    $('#delD').onclick = async () => { if (await R.confirm('حذف المسودة؟', 'حذف', true)) R.busy(null, async () => { await R.q(sb.from('transfers').delete().eq('id', id)); R.go('stock/transfers'); }); };
  };

  const countDoc = async (v, id, alive) => {
    const [c, items] = await Promise.all([R.q(sb.from('counts').select('*,warehouses(name)').eq('id', id).single()),
      R.q(sb.from('count_items').select('*,batches(batch_no,expiry,unit_cost,products(trade_name,strength,base_unit))').eq('count_id', id))]);
    if (!alive()) return;
    items.sort((a, b) => R.pname(a.batches.products).localeCompare(R.pname(b.batches.products)));
    const draft = c.status === 'draft';
    const diff = items.filter(i => i.counted_qty !== i.system_qty);
    v.innerHTML = `<div class="top"><div><h1>جرد ${esc(c.warehouses?.name)} — ${esc(c.scope)}</h1><div class="sub">${R.dt(c.created_at)} · ${items.length} وجبة · ${diff.length} فرق</div></div>
      <div class="actions">${STATUS[c.status]}${draft ? '<button class="btn" id="addI">+ صنف</button>' : ''}<a class="btn" href="#/stock/counts">رجوع</a></div></div>
      ${draft ? '<p class="note">اكتب الكمية المعدودة فعلاً بالوحدة الصغرى. تُحفظ كل خانة فوراً. عند الاعتماد تُسجل الفروقات مقابل الرصيد في تلك اللحظة.</p>' : ''}
      <div class="tbl"><table><tr><th>الصنف</th><th>الوجبة</th><th>الانتهاء</th><th class="n">النظام</th><th class="n">المعدود</th><th class="n">الفرق</th></tr>
      ${items.map(i => { const df = i.counted_qty - i.system_qty; return `<tr class="${df ? 'hl' : ''}"><td>${esc(R.pname(i.batches.products))}</td><td class="ltr">${esc(i.batches.batch_no)}</td><td>${R.d(i.batches.expiry)}</td><td class="n">${i.system_qty}</td>
        <td class="n">${draft ? `<input type="number" min="0" data-ci="${i.id}" value="${i.counted_qty}" style="width:90px">` : i.counted_qty}</td><td class="n ${df < 0 ? 'neg' : df ? 'pos-ok' : ''}">${df ? (df > 0 ? '+' : '') + df : '—'}</td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">لا وجبات</td></tr>'}</table></div>
      ${draft ? '<div class="actions"><button class="btn p" id="postC">اعتماد الجرد وتسوية الفروقات</button><button class="btn d" id="delC">حذف</button></div>' : ''}`;
    if (!draft) return;
    v.onchange = e => { const x = e.target.dataset.ci; if (x) R.q(sb.from('count_items').update({ counted_qty: Math.max(0, +e.target.value || 0) }).eq('id', x)).then(() => e.target.closest('tr').classList.add('hl')).catch(R.err); };
    $('#addI').onclick = async () => { const pr = await R.pickProduct(); if (!pr) return; R.busy(null, async () => { const n = await R.rpc('count_add_product', { c: id, prod: pr.id }); R.toast(n ? `أُضيفت ${n} وجبة` : 'موجودة في الجرد'); R.render(); }); };
    $('#postC').onclick = e => R.busy(e.currentTarget, async () => {
      if (!await R.confirm(`اعتماد الجرد؟ ${diff.length} فرق ستُسجل.`)) return;
      const r = await R.rpc('post_count', { c: id }); R.toast(`اعتُمد: ${r.differences} فرق${R.can('view_cost') ? ' بقيمة ' + R.money(r.value) : ''}`); R.render(); R.updatePill();
    });
    $('#delC').onclick = async () => { if (await R.confirm('حذف الجرد؟', 'حذف', true)) R.busy(null, async () => { await R.q(sb.from('counts').delete().eq('id', id)); R.go('stock/counts'); }); };
  };

  /* ================= read a purchase invoice from a photo (Claude) ================= */
  const shrink = file => new Promise((res, rej) => {
    if (file.type === 'application/pdf') { const r = new FileReader(); r.onload = () => res({ data: r.result.split(',')[1], media_type: file.type, url: null }); r.onerror = rej; r.readAsDataURL(file); return; }
    const img = new Image(); img.onload = () => {
      const k = Math.min(1, 2200 / Math.max(img.width, img.height)); const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', 0.85); res({ data: url.split(',')[1], media_type: 'image/jpeg', url });
    }; img.onerror = () => rej(new Error('تعذّر فتح الصورة')); img.src = URL.createObjectURL(file);
  });
  R.shrinkImage = shrink;
  const words = s => String(s || '').replace(/[^\p{L}\p{N}\s.]/gu, ' ').split(/\s+/).filter(w => w.length > 2);
  const matchProduct = async it => {
    const w = words(it.name)[0] || words(it.generic_name)[0]; if (!w) return { prods: [], refs: [] };
    const L = `%${w.replace(/[iy]/gi, '_')}%`;
    const [prods, refs] = await Promise.all([
      R.q(sb.from('products').select('id,trade_name,strength,generic_name,base_unit,product_units(id,name,factor,price)').eq('is_active', true).or(`trade_name.ilike.${L},generic_name.ilike.${L}`).limit(8)).catch(() => []),
      R.q(sb.from('drug_reference').select('id,generic_name,strength,dosage_form,trade_name,company').or(`trade_name.ilike.${L},generic_name.ilike.${L}`).limit(8)).catch(() => []),
    ]);
    const st = String(it.strength || it.name).replace(/\s/g, '').toLowerCase();
    const score = x => (String(x.strength || '').replace(/\s/g, '').toLowerCase() && st.includes(String(x.strength).replace(/\s/g, '').toLowerCase()) ? 2 : 0) + (String(x.trade_name || '').toLowerCase().startsWith(w.toLowerCase()) ? 1 : 0);
    prods.sort((a, b) => score(b) - score(a)); refs.sort((a, b) => score(b) - score(a));
    return { prods, refs };
  };

  R.readInvoicePhoto = async purchase => {
    const sh = R.modal(`<div class="tot"><h2>قراءة فاتورة شراء من صورة</h2><button class="iconbtn" data-close-btn aria-label="إغلاق">${R.icon('x', 's')}</button></div>
      <p class="sub" style="margin:0">صوّر فاتورة المذخر كاملة وواضحة ومستوية، أو ارفع ملف PDF. يقرأ البرنامج رقم الفاتورة والمذخر والأصناف والكميات والبونص وأسعار الشراء، ثم تراجعها قبل الحفظ.</p>
      <label class="btn p" style="min-height:56px;cursor:pointer">${R.icon('camera')}اختر صورة الفاتورة أو صوّرها<input type="file" id="invF" accept="image/*,application/pdf" style="display:none"></label>
      <div id="invS"></div>`);
    sh.querySelector('#invF').onchange = async e => {
      const file = e.target.files[0]; if (!file) return;
      const st = sh.querySelector('#invS');
      st.innerHTML = `<div class="empty"><div class="skel" style="width:100%"><i class="h"></i></div>جارٍ قراءة الفاتورة… (10 إلى 40 ثانية)</div>`;
      try {
        const f = await shrink(file);
        const { data: { session } } = await sb.auth.getSession();
        const r = await fetch(window.RAZ_CONFIG.url + '/functions/v1/read-invoice', { method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: window.RAZ_CONFIG.key, Authorization: 'Bearer ' + session.access_token },
          body: JSON.stringify({ data: f.data, media_type: f.media_type }) }).then(x => x.json());
        if (r.error) throw new Error(r.error);
        await reviewInvoice(r.invoice, f.url, purchase);
      } catch (er) { st.innerHTML = `<div class="msg err">${R.icon('circle-x')}<span>${esc(er.message || er)}</span></div>`; }
    };
  };

  const reviewInvoice = async (inv, imgUrl, purchase) => {
    const items = (inv.items || []).filter(x => x.name);
    const sups = await R.q(sb.from('suppliers').select('id,name').eq('is_active', true).order('name'));
    const sn = String(inv.supplier_name || '').trim();
    const supGuess = sups.find(s => sn && (s.name.includes(sn) || sn.includes(s.name)));
    const matches = await Promise.all(items.map(matchProduct));
    const margin = R.st?.margin_pct ?? 25;
    const optFor = (i, m) => `<select data-pick="${i}" style="min-width:220px">
        ${m.prods.map((p, k) => `<option value="p:${p.id}" ${k === 0 ? 'selected' : ''}>✓ ${esc(R.pname(p))}</option>`).join('')}
        ${m.refs.slice(0, 5).map((r, k) => `<option value="r:${r.id}" ${!m.prods.length && k === 0 ? 'selected' : ''}>+ صنف جديد من الدليل: ${esc(r.generic_name + ' ' + (r.strength || ''))}</option>`).join('')}
        <option value="new" ${!m.prods.length && !m.refs.length ? 'selected' : ''}>+ صنف جديد باسم الفاتورة</option><option value="skip">تجاهل هذا السطر</option></select>`;
    const sum = items.reduce((t, x) => t + (+x.qty || 0) * (+x.unit_price || 0), 0);
    const sh = R.modal(`<div class="tot"><h2>راجع الفاتورة قبل الحفظ</h2><button class="iconbtn" data-close-btn aria-label="إغلاق">${R.icon('x', 's')}</button></div>
      ${inv.notes ? `<div class="msg warn">${R.icon('info')}<span>${esc(inv.notes)}</span></div>` : ''}
      <div class="form">
        ${purchase ? '' : `<label>المذخر (المورد)<select id="rvSup">${supGuess ? '' : `<option value="new">+ مورد جديد: ${esc(sn || 'بلا اسم')}</option>`}${sups.map(s => `<option value="${s.id}" ${s.id === supGuess?.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>`}
        <label>رقم الفاتورة<input id="rvNo" dir="ltr" value="${esc(inv.invoice_no || '')}"></label>
        <label>التاريخ<input id="rvDate" type="date" value="${/^\d{4}-\d{2}-\d{2}$/.test(inv.invoice_date || '') ? inv.invoice_date : R.today()}"></label>
        ${purchase ? '' : `<label>الدفع<select id="rvPay"><option value="credit">آجل</option><option value="cash">نقدي</option></select></label>`}
        <label>نسبة الربح لكل الأصناف %<input id="rvM" type="number" step="any" value="${margin}"></label>
      </div>
      <div class="tbl" style="max-height:46vh;overflow:auto"><table><tr><th>كما في الفاتورة</th><th>يُربط بـ</th><th class="n">الكمية</th><th class="n">بونص</th><th class="n">سعر الشراء</th><th>الوجبة</th><th>الانتهاء</th></tr>
        ${items.map((x, i) => `<tr class="${x.unsure ? 'hl' : ''}"><td><b class="ltr">${esc(x.name)}</b>${x.unsure ? ' <span class="tag t-yel">تحقق</span>' : ''}<div class="small">${esc([x.strength, x.form, x.unit].filter(Boolean).join(' · '))}</div></td>
          <td>${optFor(i, matches[i])}</td>
          <td><input data-k="qty" data-i="${i}" type="number" min="0" value="${+x.qty || 0}" style="width:70px"></td>
          <td><input data-k="bonus" data-i="${i}" type="number" min="0" value="${+x.bonus || 0}" style="width:60px"></td>
          <td><input data-k="unit_price" data-i="${i}" type="number" min="0" step="any" value="${+x.unit_price || 0}" style="width:100px"></td>
          <td><input data-k="batch_no" data-i="${i}" dir="ltr" value="${esc(x.batch_no || '')}" style="width:100px"></td>
          <td><input data-k="expiry" data-i="${i}" type="date" value="${/^\d{4}-\d{2}-\d{2}$/.test(x.expiry || '') ? x.expiry : ''}"></td></tr>`).join('')}</table></div>
      <div class="tot"><span class="sub">${items.length} سطر · المجموع المقروء ${R.n(sum)}${+inv.total ? ` · المطبوع على الفاتورة ${R.n(inv.total)}` : ''}${+inv.discount ? ` · خصم ${R.n(inv.discount)}` : ''}</span>
        ${imgUrl ? `<a href="${imgUrl}" target="_blank" class="small">عرض الصورة</a>` : ''}</div>
      ${+inv.total && Math.abs(sum - (+inv.discount || 0) - inv.total) > 1 ? `<div class="msg warn">${R.icon('triangle-alert')}<span>المجموع المقروء لا يطابق مجموع الفاتورة. راجع الكميات والأسعار.</span></div>` : ''}
      <p class="note" style="margin:0">الأصناف الجديدة تُنشأ بوحدة واحدة (علبة)، وتستطيع إضافة الشريط والحبة لاحقاً من صفحة الصنف. الأسطر بلا تاريخ انتهاء تأخذ تاريخاً بعد سنتين؛ صحّحه في المسودة.</p>
      <div class="actions"><button class="btn p" id="rvGo">${R.icon('check', 's')}إنشاء مسودة فاتورة الشراء</button><button class="btn" data-close-btn>إلغاء</button></div>`);
    sh.style.maxWidth = '1100px';
    sh.oninput = e => { const el = e.target; if (el.dataset.k) items[+el.dataset.i][el.dataset.k] = el.type === 'number' ? +el.value : el.value; };
    sh.querySelector('#rvGo').onclick = e => R.busy(e.currentTarget, async () => {
      const m = +sh.querySelector('#rvM').value || 0, step = +R.st?.rounding_step || 0;
      let pid = purchase?.id;
      if (!pid) {
        let supId = sh.querySelector('#rvSup').value;
        if (supId === 'new') { const [s] = await R.q(sb.from('suppliers').insert({ name: sn || 'مذخر — ' + (inv.invoice_no || R.today()) }).select()); supId = s.id; R.forget('suppliers'); }
        const [np] = await R.q(sb.from('purchases').insert({ supplier_id: supId, supplier_invoice_no: sh.querySelector('#rvNo').value, invoice_date: sh.querySelector('#rvDate').value,
          payment_type: sh.querySelector('#rvPay').value, currency: inv.currency === 'USD' ? 'USD' : 'IQD', usd_rate: inv.currency === 'USD' ? R.st?.usd_rate : null, discount: +inv.discount || 0 }).select());
        pid = np.id;
      } else {
        const upd = { supplier_invoice_no: purchase.supplier_invoice_no || sh.querySelector('#rvNo').value };
        if (!+purchase.discount && +inv.discount) upd.discount = +inv.discount;
        await R.q(sb.from('purchases').update(upd).eq('id', pid));
      }
      const rate = inv.currency === 'USD' ? (+R.st?.usd_rate || 1) : 1;
      let added = 0;
      for (let i = 0; i < items.length; i++) {
        const x = items[i], pick = sh.querySelector(`[data-pick="${i}"]`).value; if (pick === 'skip' || !(+x.qty > 0 || +x.bonus > 0)) continue;
        let prodId, unitId;
        if (pick.startsWith('p:')) {
          const p = matches[i].prods.find(z => z.id === pick.slice(2)); prodId = p.id;
          const us = [...p.product_units].sort((a, b) => b.factor - a.factor);
          unitId = (us.find(u => u.name === (x.unit || 'علبة')) || us[0]).id;
        } else {
          const ref = pick.startsWith('r:') ? matches[i].refs.find(z => z.id === pick.slice(2)) : null;
          const [np] = await R.q(sb.from('products').insert({ trade_name: x.name.trim(), strength: x.strength || ref?.strength || '', generic_name: x.generic_name || ref?.generic_name || '',
            dosage_form: x.form || ref?.dosage_form || '', base_unit: x.unit || 'علبة', reference_id: ref?.id || null }).select());
          const [u] = await R.q(sb.from('product_units').insert({ product_id: np.id, name: x.unit || 'علبة', factor: 1, price: 0, is_default: true }).select());
          prodId = np.id; unitId = u.id;
        }
        const cost = (+x.unit_price || 0) * rate * (+x.qty || 0) / Math.max(1, (+x.qty || 0) + (+x.bonus || 0));
        await R.q(sb.from('purchase_items').insert({ purchase_id: pid, product_id: prodId, unit_id: unitId, qty: +x.qty || 0, bonus: +x.bonus || 0, unit_price: +x.unit_price || 0,
          batch_no: (x.batch_no || '').trim() || 'B-' + (sh.querySelector('#rvNo').value || R.today().replace(/-/g, '')), expiry: x.expiry || R.addDays(R.today(), 730),
          new_price: cost > 0 ? R.roundStep(cost * (1 + m / 100), step) : null }));
        added++;
      }
      R.modal(''); R.toast(`أُضيف ${added} صنف إلى المسودة. راجعها ثم اعتمدها.`);
      if (R.route().join('/') === 'purchases/' + pid) R.render(); else R.go('purchases/' + pid);
    });
  };

})();
